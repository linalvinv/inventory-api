import { useEffect, useState } from 'react'

async function request<T>(path: string, options: RequestInit = {}) {
  const response = await fetch('/api' + path, options)
  const body = await response.json()
  if (!response.ok) {
    const issue = body.details?.[0]
    throw new Error(issue ? issue.field + ': ' + issue.message : body.error ?? 'Request failed')
  }
  return body as T
}

export function save<T>(path: string, method: 'POST' | 'PUT' | 'PATCH', body?: object) {
  return request<T>(path, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
}

export function useResource<T>(path: string) {
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>()

  useEffect(() => {
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ path, data }) },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ path, error: message(error) })
      },
    )
    return () => controller.abort()
  }, [path, version])

  return {
    data: result?.path === path ? result.data : undefined,
    error: result?.path === path ? result.error : undefined,
    reload: () => setVersion((current) => current + 1),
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
