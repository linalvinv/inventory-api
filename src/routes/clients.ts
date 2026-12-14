import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import http = require('../middleware/http')
import transaction = require('../services/transaction')
import activity = require('../services/activity')
import type { PoolClient } from 'pg'

const router = express.Router()
const email = z.email().max(254)
const contactInput = z.object({
  name: z.string().trim().min(1).max(160),
  contact_name: z.string().trim().max(160).default(''),
  email: z.string().trim().pipe(z.union([email, z.literal('')])).default(''),
  additional_emails: z.array(z.string().trim().pipe(email)).optional(),
  phone: z.string().trim().max(60).default(''),
  billing_address: z.string().trim().max(1000).default(''),
  notes: z.string().trim().max(2000).default(''),
}).strict()
const clientFilters = z.object({
  ...http.pagination,
  q: z.string().trim().max(160).default(''),
  status: z.enum(['active', 'archived', 'all']).default('active'),
})

function contactValues(input: z.infer<typeof contactInput>) {
  const extra = input.additional_emails === undefined ? null : [...new Set(
    input.additional_emails.map((address) => address.toLowerCase()).filter((address) => address !== input.email.toLowerCase()),
  )]
  return [input.name, input.contact_name, input.email, extra, input.phone, input.billing_address, input.notes]
}

const contactColumns = 'name, contact_name, email, additional_emails, phone, billing_address, notes'
const contactInsert = "$1, $2, $3, coalesce($4::text[], '{}'), $5, $6, $7"
const contactUpdate = `name = $1, contact_name = $2, email = $3,
  additional_emails = coalesce($4::text[], ARRAY(
    SELECT address FROM unnest(additional_emails) AS address WHERE lower(address) <> lower($3)
  )), phone = $5, billing_address = $6, notes = $7`

const conditions = `
  WHERE c.organization_id = $3
    AND ($1 = 'all' OR ($1 = 'active' AND c.archived_at IS NULL)
      OR ($1 = 'archived' AND c.archived_at IS NOT NULL))
    AND ($2 = '' OR strpos(lower(c.name), lower($2)) > 0
      OR strpos(lower(c.contact_name), lower($2)) > 0 OR strpos(lower(c.email), lower($2)) > 0
      OR strpos(lower(array_to_string(c.additional_emails, ' ')), lower($2)) > 0
      OR EXISTS (
        SELECT 1 FROM client_locations loc
        WHERE loc.organization_id = c.organization_id AND loc.client_id = c.id
          AND (strpos(lower(loc.name), lower($2)) > 0 OR strpos(lower(loc.contact_name), lower($2)) > 0
            OR strpos(lower(loc.email), lower($2)) > 0
            OR strpos(lower(array_to_string(loc.additional_emails, ' ')), lower($2)) > 0)
      ))`

router.get('/clients', async (request, response) => {
  const filters = clientFilters.parse(request.query)
  const parameters = [filters.status, filters.q, response.locals.organization.id]
  const [items, count] = await Promise.all([
    pool.query(
      `SELECT c.*, (SELECT count(*)::integer FROM client_locations loc
        WHERE loc.organization_id = c.organization_id AND loc.client_id = c.id
          AND loc.archived_at IS NULL) AS location_count
       FROM clients c ${conditions} ORDER BY lower(c.name), c.id LIMIT $4 OFFSET $5`,
      [...parameters, filters.limit, (filters.page - 1) * filters.limit],
    ),
    pool.query<{ total: number }>(`SELECT count(*)::integer AS total FROM clients c ${conditions}`, parameters),
  ])
  response.json({ items: items.rows, total: count.rows[0]?.total ?? 0, page: filters.page, limit: filters.limit })
})

router.get('/clients/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query(
    `SELECT c.*, coalesce((
       SELECT jsonb_agg(l ORDER BY l.archived_at IS NOT NULL, lower(l.name), l.id)
       FROM client_locations l WHERE l.organization_id = c.organization_id AND l.client_id = c.id
     ), '[]'::jsonb) AS locations FROM clients c WHERE c.id = $1 AND c.organization_id = $2`,
    [id, response.locals.organization.id])
  if (!result.rowCount) throw new http.HttpError(404, 'Client not found')
  response.json(result.rows[0])
})

router.post('/clients', async (request, response) => {
  const input = contactInput.parse(request.body)
  const created = await transaction(async (database) => {
    const { rows: [client] } = await database.query(
      `INSERT INTO clients (${contactColumns}, organization_id) VALUES (${contactInsert}, $8) RETURNING *`,
      [...contactValues(input), response.locals.organization.id],
    )
    await activity.record(database, response.locals, 'Added client', 'client', client.id, input.name)
    return client
  })
  response.status(201).json(created)
})

router.put('/clients/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = contactInput.parse(request.body)
  const updated = await transaction(async (database) => {
    const { rows: [client] } = await database.query(
      `UPDATE clients SET ${contactUpdate}, updated_at = now()
       WHERE id = $8 AND archived_at IS NULL AND organization_id = $9 RETURNING *`,
      [...contactValues(input), id, response.locals.organization.id],
    )
    if (!client) throw new http.HttpError(404, 'Active client not found')
    await activity.record(database, response.locals, 'Updated client', 'client', id, input.name)
    return client
  })
  response.json(updated)
})

router.post('/clients/:id/archive', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query(
    `UPDATE clients SET updated_at = CASE WHEN archived_at IS NULL THEN now() ELSE updated_at END,
       archived_at = coalesce(archived_at, now()) WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, response.locals.organization.id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Client not found')
  response.json(result.rows[0])
})

async function lockActiveClient(database: PoolClient, clientId: number, organizationId: number) {
  const result = await database.query(
    'SELECT id FROM clients WHERE id = $1 AND organization_id = $2 AND archived_at IS NULL FOR SHARE',
    [clientId, organizationId],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Active client not found')
}

router.get('/clients/:id/locations', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const scope = [id, response.locals.organization.id]
  const parent = await pool.query('SELECT id FROM clients WHERE id = $1 AND organization_id = $2', scope)
  if (!parent.rowCount) throw new http.HttpError(404, 'Client not found')
  const locations = await pool.query(
    `SELECT * FROM client_locations WHERE client_id = $1 AND organization_id = $2
     ORDER BY archived_at IS NOT NULL, lower(name), id`, scope,
  )
  response.json({ items: locations.rows })
})

router.post('/clients/:id/locations', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const organizationId = response.locals.organization.id
  const input = contactInput.parse(request.body)
  const location = await transaction(async (database) => {
    await lockActiveClient(database, id, organizationId)
    const result = await database.query(
      `INSERT INTO client_locations (${contactColumns}, client_id, organization_id)
       VALUES (${contactInsert}, $8, $9) RETURNING *`,
      [...contactValues(input), id, organizationId],
    )
    await activity.record(database, response.locals, 'Added client location', 'client', id, input.name)
    return result.rows[0]
  })
  response.status(201).json(location)
})

router.put('/clients/:id/locations/:locationId', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const locationId = http.id.parse(request.params.locationId)
  const organizationId = response.locals.organization.id
  const input = contactInput.parse(request.body)
  const location = await transaction(async (database) => {
    await lockActiveClient(database, id, organizationId)
    const result = await database.query(
      `UPDATE client_locations SET ${contactUpdate}
       WHERE id = $8 AND client_id = $9 AND organization_id = $10 AND archived_at IS NULL RETURNING *`,
      [...contactValues(input), locationId, id, organizationId],
    )
    if (!result.rowCount) throw new http.HttpError(404, 'Active location not found')
    await activity.record(database, response.locals, 'Updated client location', 'client', id, input.name)
    return result.rows[0]
  })
  response.json(location)
})

router.post('/clients/:id/locations/:locationId/archive', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const locationId = http.id.parse(request.params.locationId)
  const organizationId = response.locals.organization.id
  const location = await transaction(async (database) => {
    await lockActiveClient(database, id, organizationId)
    const result = await database.query(
      `UPDATE client_locations SET archived_at = coalesce(archived_at, now())
       WHERE id = $1 AND client_id = $2 AND organization_id = $3 RETURNING *`,
      [locationId, id, organizationId],
    )
    if (!result.rowCount) throw new http.HttpError(404, 'Location not found')
    return result.rows[0]
  })
  response.json(location)
})

export = router
