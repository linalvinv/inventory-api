import type { Organization } from '../models'
import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import access = require('../middleware/access')
import http = require('../middleware/http')
import auth = require('../services/auth')
import activity = require('../services/activity')
import transaction = require('../services/transaction')

const accounts = express.Router()
const members = express.Router()
const name = z.object({ name: z.string().trim().min(1).max(100) }).strict()
const invitation = z.object({ email: auth.email, role: z.enum(['admin', 'user']) }).strict()

accounts.get('/organizations', async (_request, response) => {
  const result = await pool.query<Organization>(
    `SELECT o.id, o.name, m.role FROM organizations o
     JOIN organization_members m ON m.organization_id = o.id WHERE m.user_id = $1 ORDER BY lower(o.name), o.id`,
    [response.locals.user.id],
  )
  response.json({ items: result.rows })
})

accounts.post('/organizations', async (request, response) => {
  const input = name.parse(request.body)
  const organization = await transaction(async (client) => {
    const { rows } = await client.query<{ id: number; name: string }>(
      'INSERT INTO organizations (name) VALUES ($1) RETURNING id, name', [input.name],
    )
    const organization = rows[0]!
    await client.query(
      "INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'admin')",
      [organization.id, response.locals.user.id],
    )
    return { ...organization, role: 'admin' }
  })
  response.status(201).json(organization)
})

accounts.post('/invitations/accept', async (request, response) => {
  const { token } = z.object({ token: auth.token }).strict().parse(request.body)
  const user = response.locals.user
  const id = await transaction(async (client) => {
    const { rows } = await client.query<{ organization_id: number; role: Organization['role'] }>(
      `DELETE FROM organization_invites WHERE token_hash = $1 AND email = $2 AND expires_at > now()
       RETURNING organization_id, role`,
      [auth.digest(token), user.email],
    )
    const invite = rows[0]
    if (!invite) throw new http.HttpError(404, 'Invitation is invalid, expired, or belongs to a different email')
    const membership = await client.query(
      `INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [invite.organization_id, user.id, invite.role],
    )
    if (membership.rowCount) {
      await activity.record(client, { organization: { id: invite.organization_id }, user },
        'Joined business', 'member', user.id, 'Accepted invitation as ' + invite.role)
    }
    return invite.organization_id
  })
  response.json({ id })
})

members.get('/members', access.requireAdmin, async (_request, response) => {
  const organizationId = response.locals.organization.id
  const [roster, pending] = await Promise.all([
    pool.query(
      `SELECT u.id, u.email, m.role FROM organization_members m JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1 ORDER BY u.email`, [organizationId],
    ),
    pool.query(
      `SELECT id, email, role, expires_at FROM organization_invites
       WHERE organization_id = $1 AND expires_at > now() ORDER BY email`, [organizationId],
    ),
  ])
  response.json({ members: roster.rows, invitations: pending.rows })
})

members.get('/members/:id/activity', access.requireAdmin, async (request, response) => {
  const id = http.id.parse(request.params.id)
  const { page, limit } = z.object(http.pagination).parse(request.query)
  const scope = [response.locals.organization.id, id]
  const { rows: [member] } = await pool.query(
    `SELECT u.id, u.email, m.role FROM organization_members m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.user_id = $2`, scope,
  )
  if (!member) throw new http.HttpError(404, 'Member not found')

  const [items, count] = await Promise.all([
    pool.query(
      `SELECT id, action, subject_type, subject_id, detail, created_at FROM member_activity
       WHERE organization_id = $1 AND actor_user_id = $2
       ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`, [...scope, limit, (page - 1) * limit],
    ),
    pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM member_activity WHERE organization_id = $1 AND actor_user_id = $2', scope,
    ),
  ])
  response.json({ member, items: items.rows, total: count.rows[0]!.total, page, limit })
})

members.post('/invitations', access.requireAdmin, async (request, response) => {
  const input = invitation.parse(request.body)
  const organizationId = response.locals.organization.id
  const token = auth.newToken()
  await transaction(async (client) => {
    const { rows: [invite] } = await client.query<{ id: number }>(
      `INSERT INTO organization_invites (organization_id, email, role, token_hash, expires_at)
       SELECT $1, $2::text, $3, $4, now() + interval '7 days' WHERE NOT EXISTS (
         SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1 AND u.email = $2
       )
       ON CONFLICT (organization_id, email) DO UPDATE SET
         role = excluded.role, token_hash = excluded.token_hash, expires_at = excluded.expires_at
       RETURNING id`, [organizationId, input.email, input.role, auth.digest(token)],
    )
    if (!invite) throw new http.HttpError(409, 'This email is already a member')
    await activity.record(client, response.locals, 'Invited member', 'invitation', invite.id, input.email + ' · ' + input.role)
  })
  response.status(201).json({ token })
})

members.delete('/invitations/:id', access.requireAdmin, async (request, response) => {
  const id = http.id.parse(request.params.id)
  await transaction(async (client) => {
    const { rows: [invite] } = await client.query<{ email: string; role: string }>(
      'DELETE FROM organization_invites WHERE id = $1 AND organization_id = $2 RETURNING email, role',
      [id, response.locals.organization.id],
    )
    if (invite) await activity.record(client, response.locals, 'Revoked invitation', 'invitation', id, invite.email + ' · ' + invite.role)
  })
  response.json({ ok: true })
})

export = { accounts, members }
