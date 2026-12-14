import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import http = require('../middleware/http')
import invoices = require('../services/invoices')

const router = express.Router()
const rowId = z.int().positive().max(2_147_483_647)
const draftInput = z.object({
  client_id: rowId.nullable().default(null),
  client_location_id: rowId.nullable().optional(),
  discount_cents: z.int().min(0).max(1_000_000_000_000_000).default(0),
  tax_bps: z.int().min(0).max(10_000).default(0),
  items: z.array(z.object({
    product_id: rowId,
    quantity: z.int().min(1).max(100_000),
    unit_price_cents: z.int().min(0).max(100_000_000),
  }).strict()).max(100),
}).strict().refine(
  ({ items }) => new Set(items.map((item) => item.product_id)).size === items.length,
  { path: ['items'], message: 'Use one line per product' },
)

const totalCents = z.string().regex(/^\d{1,19}$/).pipe(z.coerce.bigint<string>().max(9_223_372_036_854_775_807n))
const filters = z.object({
  ...http.pagination,
  q: z.string().trim().max(160).default(''),
  status: z.enum(['all', 'draft', 'finalized', 'void']).default('all'),
  payment: z.enum(['all', 'paid', 'unpaid']).default('all'),
  client: http.id.optional(),
  location: z.union([z.literal('main'), http.id]).optional(),
  sort: z.enum(['newest', 'oldest', 'price_asc', 'price_desc']).default('newest'),
  min_total_cents: totalCents.optional(),
  max_total_cents: totalCents.optional(),
}).refine(
  ({ min_total_cents, max_total_cents }) =>
    min_total_cents === undefined || max_total_cents === undefined || min_total_cents <= max_total_cents,
  { path: ['max_total_cents'], message: 'Maximum invoice total must be at least the minimum' },
)

const newest = 'i.created_at DESC, i.id DESC'
const invoiceOrder = {
  newest,
  oldest: 'i.created_at ASC, i.id ASC',
  price_asc: 'i.total_cents ASC, ' + newest,
  price_desc: 'i.total_cents DESC, ' + newest,
}
const customerName = "CASE WHEN i.status = 'draft' THEN c.name ELSE i.client_snapshot ->> 'name' END"
const locationName = "CASE WHEN i.status = 'draft' THEN loc.name ELSE i.client_snapshot ->> 'location_name' END"
const customerJoins = `
  LEFT JOIN clients c ON c.id = i.client_id AND c.organization_id = i.organization_id
  LEFT JOIN client_locations loc ON loc.id = i.client_location_id AND loc.client_id = i.client_id
    AND loc.organization_id = i.organization_id`
const invoiceConditions = `
  WHERE i.organization_id = $1
    AND ($2::integer IS NULL OR i.client_id = $2)
    AND ($3 = 'all' OR i.status = $3)
    AND ($4 = 'all' OR i.payment_status = $4)
    AND ($5 = '' OR strpos(i.id::text, $5) > 0 OR strpos(lower(${customerName}), lower($5)) > 0
      OR strpos(lower(${locationName}), lower($5)) > 0)
    AND (NOT $6::boolean OR i.client_location_id IS NULL)
    AND ($7::integer IS NULL OR i.client_location_id = $7)
    AND ($8::bigint IS NULL OR i.total_cents >= $8)
    AND ($9::bigint IS NULL OR i.total_cents <= $9)`

async function getInvoice(organizationId: number, id: number) {
  const result = await pool.query(
    `SELECT i.*, ${customerName} AS client_name, ${locationName} AS client_location_name,
      coalesce((
        SELECT json_agg(json_build_object(
          'product_id', li.product_id,
          'product_name', coalesce(li.product_name, p.name),
          'product_sku', coalesce(li.product_sku, p.sku),
          'quantity', li.quantity,
          'unit_price_cents', li.unit_price_cents
        ) ORDER BY li.product_id)
        FROM invoice_items li JOIN products p ON p.id = li.product_id
        WHERE li.invoice_id = i.id AND li.organization_id = i.organization_id
      ), '[]'::json) AS items
     FROM invoices i ${customerJoins} WHERE i.id = $1 AND i.organization_id = $2`,
    [id, organizationId],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Invoice not found')
  return result.rows[0]
}

async function listInvoices(organizationId: number, input: z.infer<typeof filters>, historyClientId?: number) {
  const parameters = [
    organizationId, historyClientId ?? input.client ?? null, input.status, input.payment, input.q,
    input.location === 'main', typeof input.location === 'number' ? input.location : null,
    input.min_total_cents ?? null, input.max_total_cents ?? null,
  ]
  const clientTotals = historyClientId === undefined ? '' : `,
    count(*) FILTER (WHERE i.status = 'finalized')::integer AS purchases,
    coalesce(sum(i.total_cents) FILTER (WHERE i.status = 'finalized'), 0)::text AS spending_cents`
  const [items, count] = await Promise.all([
    pool.query(
      `SELECT i.id, i.client_id, i.status, i.payment_status, i.total_cents, i.created_at, i.finalized_at,
         ${customerName} AS client_name, ${locationName} AS client_location_name
       FROM invoices i ${customerJoins} ${invoiceConditions}
       ORDER BY ${invoiceOrder[input.sort]} LIMIT $10 OFFSET $11`,
      [...parameters, input.limit, (input.page - 1) * input.limit],
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::integer AS total ${clientTotals} FROM invoices i ${customerJoins} ${invoiceConditions}`,
      parameters,
    ),
  ])
  return { items: items.rows, ...count.rows[0], page: input.page, limit: input.limit }
}

router.get('/invoices', async (request, response) => {
  response.json(await listInvoices(response.locals.organization.id, filters.parse(request.query)))
})

router.get('/invoices/:id', async (request, response) => {
  response.json(await getInvoice(response.locals.organization.id, http.id.parse(request.params.id)))
})

router.post('/invoices', async (request, response) => {
  const organizationId = response.locals.organization.id
  const id = await invoices.saveDraft(response.locals, draftInput.parse(request.body), null)
  response.status(201).json(await getInvoice(organizationId, id))
})

router.put('/invoices/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const organizationId = response.locals.organization.id
  await invoices.saveDraft(response.locals, draftInput.parse(request.body), id)
  response.json(await getInvoice(organizationId, id))
})

router.post('/invoices/:id/finalize', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const organizationId = response.locals.organization.id
  await invoices.finalizeInvoice(response.locals, id)
  response.json(await getInvoice(organizationId, id))
})

router.patch('/invoices/:id/payment', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = z.object({ payment_status: z.enum(['paid', 'unpaid']) }).strict().parse(request.body)
  const organizationId = response.locals.organization.id
  await invoices.markPayment(response.locals, id, input.payment_status)
  response.json(await getInvoice(organizationId, id))
})

router.post('/invoices/:id/void', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = z.object({ reason: z.string().trim().min(1).max(500) }).strict().parse(request.body)
  const organizationId = response.locals.organization.id
  await invoices.voidInvoice(response.locals, id, input.reason)
  response.json(await getInvoice(organizationId, id))
})

router.get('/clients/:id/history', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const organizationId = response.locals.organization.id
  const input = filters.parse(request.query)
  const client = await pool.query('SELECT id FROM clients WHERE id = $1 AND organization_id = $2', [id, organizationId])
  if (!client.rowCount) throw new http.HttpError(404, 'Client not found')
  response.json(await listInvoices(organizationId, input, id))
})

export = router
