import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import http = require('../middleware/http')
import invoices = require('../services/invoices')

const router = express.Router()
const rowId = z.int().positive().max(2_147_483_647)
const draftInput = z.object({
  client_id: rowId.nullable().default(null),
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

const filters = z.object({
  ...http.pagination,
  q: z.string().trim().max(160).default(''),
  status: z.enum(['all', 'draft', 'finalized', 'void']).default('all'),
  payment: z.enum(['all', 'paid', 'unpaid']).default('all'),
  client: http.id.optional(),
})
const customerName = "CASE WHEN i.status = 'draft' THEN c.name ELSE i.client_snapshot ->> 'name' END"
const invoiceConditions = `
  WHERE ($1 = 'all' OR i.status = $1)
    AND ($2 = 'all' OR i.payment_status = $2)
    AND ($3::integer IS NULL OR i.client_id = $3)
    AND ($4 = '' OR strpos(i.id::text, $4) > 0 OR strpos(lower(${customerName}), lower($4)) > 0)`

async function getInvoice(id: number) {
  const result = await pool.query(
    `SELECT i.*, ${customerName} AS client_name,
      coalesce((
        SELECT json_agg(json_build_object(
          'product_id', li.product_id,
          'product_name', coalesce(li.product_name, p.name),
          'product_sku', coalesce(li.product_sku, p.sku),
          'quantity', li.quantity,
          'unit_price_cents', li.unit_price_cents
        ) ORDER BY li.product_id)
        FROM invoice_items li JOIN products p ON p.id = li.product_id WHERE li.invoice_id = i.id
      ), '[]'::json) AS items
     FROM invoices i LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
    [id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Invoice not found')
  return result.rows[0]
}

router.get('/invoices', async (request, response) => {
  const input = filters.parse(request.query)
  const parameters = [input.status, input.payment, input.client ?? null, input.q]
  const [items, count] = await Promise.all([
    pool.query(
      `SELECT i.id, i.client_id, i.status, i.payment_status, i.total_cents, i.created_at, i.finalized_at,
         ${customerName} AS client_name
       FROM invoices i LEFT JOIN clients c ON c.id = i.client_id ${invoiceConditions}
       ORDER BY i.id DESC LIMIT $5 OFFSET $6`,
      [...parameters, input.limit, (input.page - 1) * input.limit],
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::integer AS total FROM invoices i LEFT JOIN clients c ON c.id = i.client_id ${invoiceConditions}`,
      parameters,
    ),
  ])
  response.json({ items: items.rows, total: count.rows[0]?.total ?? 0, page: input.page, limit: input.limit })
})

router.get('/invoices/:id', async (request, response) => {
  response.json(await getInvoice(http.id.parse(request.params.id)))
})

router.post('/invoices', async (request, response) => {
  const id = await invoices.saveDraft(draftInput.parse(request.body), null)
  response.status(201).json(await getInvoice(id))
})

router.put('/invoices/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  await invoices.saveDraft(draftInput.parse(request.body), id)
  response.json(await getInvoice(id))
})

router.post('/invoices/:id/finalize', async (request, response) => {
  const id = http.id.parse(request.params.id)
  await invoices.finalizeInvoice(id)
  response.json(await getInvoice(id))
})

router.patch('/invoices/:id/payment', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = z.object({ payment_status: z.enum(['paid', 'unpaid']) }).strict().parse(request.body)
  await invoices.markPayment(id, input.payment_status)
  response.json(await getInvoice(id))
})

router.post('/invoices/:id/void', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = z.object({ reason: z.string().trim().min(1).max(500) }).strict().parse(request.body)
  await invoices.voidInvoice(id, input.reason)
  response.json(await getInvoice(id))
})

router.get('/clients/:id/history', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const pagination = z.object(http.pagination).parse(request.query)
  const client = await pool.query('SELECT id FROM clients WHERE id = $1', [id])
  if (!client.rowCount) throw new http.HttpError(404, 'Client not found')

  const [items, summary] = await Promise.all([
    pool.query(
      `SELECT id, status, payment_status, total_cents, created_at, finalized_at
       FROM invoices WHERE client_id = $1 ORDER BY id DESC LIMIT $2 OFFSET $3`,
      [id, pagination.limit, (pagination.page - 1) * pagination.limit],
    ),
    pool.query(
      `SELECT count(*)::integer AS total,
         count(*) FILTER (WHERE status = 'finalized')::integer AS purchases,
         coalesce(sum(total_cents) FILTER (WHERE status = 'finalized'), 0)::text AS spending_cents
       FROM invoices WHERE client_id = $1`,
      [id],
    ),
  ])
  response.json({ items: items.rows, ...summary.rows[0], page: pagination.page, limit: pagination.limit })
})

export = router
