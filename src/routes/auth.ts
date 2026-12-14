import type { User } from '../models'
import express = require('express')
import type { RequestHandler } from 'express'
import z = require('zod')
import pool = require('../config/database')
import auth = require('../services/auth')
import http = require('../middleware/http')
import transaction = require('../services/transaction')

const router = express.Router()
const credentials = z.object({ email: auth.email, password: z.string().min(1).max(128) }).strict()
const registration = credentials.extend({ password: z.string().min(12).max(128) })

// Bound password hashing work across requests to the server.
let activeChecks = 0
let attempts = 0
let resetAt = 0
function limitPasswordAttempts(handler: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    const now = Date.now()
    if (now >= resetAt) {
      attempts = 0
      resetAt = now + 60_000
    }
    if (attempts >= 30 || activeChecks >= 2) {
      response.set('Retry-After', String(attempts >= 30 ? Math.ceil((resetAt - now) / 1000) : 1))
      throw new http.HttpError(429, 'Too many sign-in attempts. Try again shortly.')
    }
    attempts++
    activeChecks++
    try {
      await handler(request, response, next)
    } finally {
      activeChecks--
    }
  }
}

router.get('/auth/session', async (request, response) => {
  response.json({ user: await auth.currentUser(request) })
})

router.post('/auth/register', limitPasswordAttempts(async (request, response) => {
  const input = registration.parse(request.body)
  const passwordHash = await auth.hashPassword(input.password)
  const { user, session } = await transaction(async (client) => {
    const result = await client.query<User>(
      'INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO NOTHING RETURNING id, email', [input.email],
    )
    const user = result.rows[0]
    if (!user) throw new http.HttpError(409, 'An account with this email already exists')
    await client.query('INSERT INTO password_credentials (user_id, password_hash) VALUES ($1, $2)', [user.id, passwordHash])
    const session = await auth.createSession(client, user.id, auth.readSession(request))
    return { user, session }
  })
  auth.setSession(response, session)
  response.status(201).json({ user })
}))

router.post('/auth/login', limitPasswordAttempts(async (request, response) => {
  const input = credentials.parse(request.body)
  const result = await pool.query<User & { password_hash: string }>(
    'SELECT u.id, u.email, p.password_hash FROM users u JOIN password_credentials p ON p.user_id = u.id WHERE u.email = $1',
    [input.email],
  )
  const account = result.rows[0]
  if (!(await auth.matchesPassword(input.password, account?.password_hash)) || !account) {
    throw new http.HttpError(401, 'Email or password is incorrect')
  }
  const session = await transaction((client) => auth.createSession(client, account.id, auth.readSession(request)))
  auth.setSession(response, session)
  response.json({ user: { id: account.id, email: account.email } })
}))

router.post('/auth/logout', async (request, response) => {
  const session = auth.readSession(request)
  if (session) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [session])
  auth.clearSession(response)
  response.json({ user: null })
})

export = router
