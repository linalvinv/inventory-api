import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import http = require('../middleware/http')

const router = express.Router()
const clientInput = z.object({
  name: z.string().trim().min(1).max(160),
  contact_name: z.string().trim().max(160).default(''),
  email: z.string().trim().max(254).pipe(z.union([z.email(), z.literal('')])).default(''),
  phone: z.string().trim().max(60).default(''),
  billing_address: z.string().trim().max(1000).default(''),
  notes: z.string().trim().max(2000).default(''),
}).strict()
const clientFilters = z.object({
  ...http.pagination,
  q: z.string().trim().max(160).default(''),
  status: z.enum(['active', 'archived', 'all']).default('active'),
})
const conditions = `
  WHERE ($1 = 'all' OR ($1 = 'active' AND archived_at IS NULL)
    OR ($1 = 'archived' AND archived_at IS NOT NULL))
    AND ($2 = '' OR strpos(lower(name), lower($2)) > 0
      OR strpos(lower(contact_name), lower($2)) > 0 OR strpos(lower(email), lower($2)) > 0)`

router.get('/clients', async (request, response) => {
  const filters = clientFilters.parse(request.query)
  const parameters = [filters.status, filters.q]
  const [items, count] = await Promise.all([
    pool.query(`SELECT * FROM clients ${conditions} ORDER BY lower(name), id LIMIT $3 OFFSET $4`,
      [...parameters, filters.limit, (filters.page - 1) * filters.limit]),
    pool.query<{ total: number }>(`SELECT count(*)::integer AS total FROM clients ${conditions}`, parameters),
  ])
  response.json({ items: items.rows, total: count.rows[0]?.total ?? 0, page: filters.page, limit: filters.limit })
})

router.get('/clients/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query('SELECT * FROM clients WHERE id = $1', [id])
  if (!result.rowCount) throw new http.HttpError(404, 'Client not found')
  response.json(result.rows[0])
})

router.post('/clients', async (request, response) => {
  const input = clientInput.parse(request.body)
  const result = await pool.query(
    `INSERT INTO clients (name, contact_name, email, phone, billing_address, notes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [input.name, input.contact_name, input.email, input.phone, input.billing_address, input.notes],
  )
  response.status(201).json(result.rows[0])
})

router.put('/clients/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = clientInput.parse(request.body)
  const result = await pool.query(
    `UPDATE clients SET name = $2, contact_name = $3, email = $4, phone = $5,
       billing_address = $6, notes = $7, updated_at = now()
     WHERE id = $1 AND archived_at IS NULL RETURNING *`,
    [id, input.name, input.contact_name, input.email, input.phone, input.billing_address, input.notes],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Active client not found')
  response.json(result.rows[0])
})

router.post('/clients/:id/archive', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query(
    `UPDATE clients SET updated_at = CASE WHEN archived_at IS NULL THEN now() ELSE updated_at END,
       archived_at = coalesce(archived_at, now()) WHERE id = $1 RETURNING *`,
    [id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Client not found')
  response.json(result.rows[0])
})

export = router
