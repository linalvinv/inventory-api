import type { ErrorRequestHandler, RequestHandler } from 'express'
import z = require('zod')

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const id = z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(2_147_483_647))
const pagination = {
  page: z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(100_000)).default(1),
  limit: z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(100)).default(20),
}

const localApi: RequestHandler = (request, response, next) => {
  const localHost = request.hostname === '127.0.0.1' || request.hostname === 'localhost'
  const origin = request.get('origin')
  if (!localHost || (origin && origin !== 'http://' + request.get('host'))) {
    response.status(403).json({ error: 'Use the local app to access this API' })
    return
  }
  next()
}

const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error)
    return
  }

  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message })
    return
  }

  if (error instanceof z.ZodError) {
    response.status(400).json({
      error: 'Invalid input',
      details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    })
    return
  }

  if (typeof error === 'object' && error !== null) {
    if ('type' in error && error.type === 'entity.parse.failed') {
      response.status(400).json({ error: 'Invalid JSON' })
      return
    }
    if ('type' in error && error.type === 'entity.too.large') {
      response.status(413).json({ error: 'Request body is too large' })
      return
    }
    if ('code' in error && error.code === '23505') {
      response.status(409).json({ error: 'A record with that unique value already exists' })
      return
    }
    if ('code' in error && error.code === '23503') {
      response.status(409).json({ error: 'A referenced record does not exist or is still in use' })
      return
    }
  }

  console.error('Unexpected request error', error instanceof Error ? error.name : typeof error)
  response.status(500).json({ error: 'An unexpected server error occurred' })
}

export = { HttpError, handleError, id, pagination, localApi }
