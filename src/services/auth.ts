import type { User } from '../models'
import crypto = require('node:crypto')
import type { Request, Response } from 'express'
import type { PoolClient } from 'pg'
import z = require('zod')
import pool = require('../config/database')
import publicUrl = require('../config/site')

const cookieName = 'inventory_session'
const sessionSeconds = 7 * 24 * 60 * 60
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: Boolean(publicUrl), path: '/' }
const tokenPattern = /^[a-f0-9]{64}$/
const passwordOptions = { N: 65_536, r: 8, p: 1, maxmem: 80 * 1024 * 1024 }
const dummyHash = `${'0'.repeat(32)}:${'0'.repeat(64)}`
const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
const token = z.string().regex(tokenPattern)

function newToken() {
  return crypto.randomBytes(32).toString('hex')
}

function digest(value: string) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function derivePassword(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 32, passwordOptions, (error, derived) => {
      if (error) reject(error)
      else resolve(derived)
    })
  })
}

async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex')
  return salt + ':' + (await derivePassword(password, salt)).toString('hex')
}

async function matchesPassword(password: string, hash: string | undefined) {
  const [salt, expected] = (hash ?? dummyHash).split(':') as [string, string]
  const derived = await derivePassword(password, salt)
  return crypto.timingSafeEqual(derived, Buffer.from(expected, 'hex')) && hash !== undefined
}

function readSession(request: Request) {
  const value = request.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  return value && tokenPattern.test(value) ? digest(value) : null
}

async function createSession(client: PoolClient, userId: number, oldSession: string | null) {
  const value = newToken()
  await client.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1', [oldSession])
  await client.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 second')",
    [digest(value), userId, sessionSeconds],
  )
  return value
}

function setSession(response: Response, value: string) {
  response.cookie(cookieName, value, { ...cookieOptions, maxAge: sessionSeconds * 1000 })
}

function clearSession(response: Response) {
  response.clearCookie(cookieName, cookieOptions)
}

async function currentUser(request: Request) {
  const session = readSession(request)
  if (!session) return null
  const result = await pool.query<User>(
    `SELECT u.id, u.email FROM users u JOIN sessions s ON s.user_id = u.id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [session],
  )
  return result.rows[0] ?? null
}

export = { email, token, newToken, digest, hashPassword, matchesPassword, readSession, createSession, setSession, clearSession, currentUser }
