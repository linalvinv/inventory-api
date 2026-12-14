import type { ErrorRequestHandler, RequestHandler } from 'express'
import z = require('zod')
import publicUrl = require('../config/site')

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

const databaseConnectionErrors = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', '57P03',
])

function databaseMessage(error: object) {
  const code = 'code' in error ? String(error.code) : ''
  if (code === '42P01' || code === '42703') {
    return publicUrl ? 'The database needs setup. Contact your administrator.'
      : 'The database schema needs setup. Run npm run db:setup and try again.'
  }
  if (code === '3D000' || code === '28000' || code === '28P01' || code === '42501') {
    return publicUrl ? 'The database rejected the connection or access. Contact your administrator.'
      : 'PostgreSQL rejected the connection or access. Check the credentials in .env and the database role permissions.'
  }
  const connectionTimedOut = error instanceof Error && error.message === 'Connection terminated due to connection timeout'
  if (databaseConnectionErrors.has(code) || code.startsWith('08') || connectionTimedOut) {
    return publicUrl ? 'The database is temporarily unavailable. Try again shortly.'
      : 'Could not connect to PostgreSQL. Start the PostgreSQL server and check PGHOST and PGPORT in .env.'
  }
}

const sameOriginApi: RequestHandler = (request, response, next) => {
  const host = request.get('host')
  const allowedHost = publicUrl ? host === publicUrl.host
    : request.hostname === '127.0.0.1' || request.hostname === 'localhost'
  const origin = request.get('origin')
  const allowedOrigin = publicUrl?.origin ?? 'http://' + host
  if (!allowedHost || (origin && origin !== allowedOrigin)) {
    response.status(403).json({ error: 'Use the app at its configured address to access this API' })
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
    const unavailable = databaseMessage(error)
    if (unavailable) {
      response.status(503).json({ error: unavailable })
      return
    }
  }

  console.error('Unexpected request error', error instanceof Error ? error.name : typeof error)
  response.status(500).json({ error: 'An unexpected server error occurred' })
}

export = { HttpError, handleError, id, pagination, sameOriginApi }
