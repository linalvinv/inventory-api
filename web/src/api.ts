import { createContext, useContext, useEffect, useState } from 'react'

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type Transport = (path: string, method: Method | 'GET', body?: object) => Promise<unknown>

export const WorkspaceScope = createContext<{ prefix: string; onExpired: () => void; transport?: Transport }>({
  prefix: '', onExpired: () => {},
})

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, options: RequestInit = {}) {
  let response: Response
  try {
    response = await fetch('/api' + path, options)
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error('Could not reach the Inventory API. Check that the server is running.')
  }
  const contentType = response.headers.get('content-type')
  if (!contentType?.includes('application/json')) {
    throw new Error('The Inventory API is unavailable. Check that the server is running.')
  }
  const body = await response.json()
  if (!response.ok) {
    const issue = body.details?.[0]
    throw new ApiError(response.status, issue ? issue.field + ': ' + issue.message : body.error ?? 'Request failed')
  }
  return body as T
}

export function save<T>(path: string, method: Method, body?: object) {
  return request<T>(path, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
}

export function useSave() {
  const { prefix, onExpired, transport } = useContext(WorkspaceScope)
  return async <T>(path: string, method: Method, body?: object) => {
    try {
      if (transport) return await transport(prefix + path, method, body) as T
      return await save<T>(prefix + path, method, body)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired()
      throw error
    }
  }
}

export function useResource<T>(path: string) {
  const { prefix, onExpired, transport } = useContext(WorkspaceScope)
  const endpoint = prefix + path
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>()

  useEffect(() => {
    const controller = new AbortController()
    const response = transport ? transport(endpoint, 'GET') as Promise<T> : request<T>(endpoint, { signal: controller.signal })
    response.then(
      (data) => { if (!controller.signal.aborted) setResult({ path: endpoint, data }) },
      (error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) onExpired()
        setResult({ path: endpoint, error: message(error) })
      },
    )
    return () => controller.abort()
  }, [endpoint, onExpired, transport, version])

  return {
    data: result?.path === endpoint ? result.data : undefined,
    error: result?.path === endpoint ? result.error : undefined,
    reload: () => setVersion((current) => current + 1),
    update: (data: T) => setResult({ path: endpoint, data }),
  }
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(message(failure))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run }
}

export function query(parameters: Record<string, string | number>) {
  return '?' + new URLSearchParams(Object.entries(parameters).map(([key, value]) => [key, String(value)]))
}
