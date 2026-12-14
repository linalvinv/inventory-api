import express = require('express')
import z = require('zod')
import pool = require('../config/database')
import http = require('../middleware/http')
import inventory = require('../services/inventory')
import transaction = require('../services/transaction')
import activity = require('../services/activity')

const router = express.Router()
const categoryInput = z.object({ name: z.string().trim().min(1).max(100) }).strict()
const productInput = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9._-]{1,40}$/),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(''),
  category_id: z.int().positive().max(2_147_483_647).nullable().default(null),
  price_cents: z.int().min(0).max(100_000_000),
  cost_cents: z.int().min(0).max(100_000_000),
  low_stock_threshold: z.int().min(0).max(2_147_483_647).default(0),
}).strict()
const productFilters = z.object({
  ...http.pagination,
  q: z.string().trim().max(160).default(''),
  category: http.id.optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  stock: z.enum(['all', 'low', 'out']).default('all'),
  sort: z.enum(['name', 'sku', 'stock', 'price', 'newest']).default('name'),
})
const movementInput = z.object({
  kind: z.enum(['receipt', 'issue', 'adjustment']),
  quantity_delta: z.int().min(-2_147_483_647).max(2_147_483_647),
  note: z.string().trim().min(1).max(500),
}).strict().refine((input) => {
  if (input.kind === 'receipt') return input.quantity_delta > 0
  if (input.kind === 'issue') return input.quantity_delta < 0
  return input.quantity_delta !== 0
}, { path: ['quantity_delta'], message: 'Use a positive receipt, a negative issue, or a nonzero adjustment' })

const productOrder = {
  name: 'lower(p.name), p.id',
  sku: 'p.sku, p.id',
  stock: 'p.quantity, p.id',
  price: 'p.price_cents, p.id',
  newest: 'p.id DESC',
}
const productConditions = `
  WHERE ($1 = 'all' OR ($1 = 'active' AND p.archived_at IS NULL)
    OR ($1 = 'archived' AND p.archived_at IS NOT NULL))
    AND ($2::integer IS NULL OR p.category_id = $2)
    AND ($3 = '' OR strpos(lower(p.name), lower($3)) > 0 OR strpos(lower(p.sku), lower($3)) > 0)
    AND ($4 = 'all' OR ($4 = 'out' AND p.quantity = 0)
      OR ($4 = 'low' AND p.quantity <= p.low_stock_threshold))
    AND p.organization_id = $5`

router.get('/categories', async (_request, response) => {
  const result = await pool.query('SELECT id, name FROM categories WHERE organization_id = $1 ORDER BY lower(name), id',
    [response.locals.organization.id])
  response.json({ items: result.rows })
})

router.post('/categories', async (request, response) => {
  const category = categoryInput.parse(request.body)
  const result = await pool.query('INSERT INTO categories (name, organization_id) VALUES ($1, $2) RETURNING id, name',
    [category.name, response.locals.organization.id])
  response.status(201).json(result.rows[0])
})

router.put('/categories/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const category = categoryInput.parse(request.body)
  const result = await pool.query('UPDATE categories SET name = $2 WHERE id = $1 AND organization_id = $3 RETURNING id, name',
    [id, category.name, response.locals.organization.id])
  if (!result.rowCount) throw new http.HttpError(404, 'Category not found')
  response.json(result.rows[0])
})

router.get('/products', async (request, response) => {
  const filters = productFilters.parse(request.query)
  const parameters = [filters.status, filters.category ?? null, filters.q, filters.stock, response.locals.organization.id]
  const [items, count] = await Promise.all([
    pool.query(
      `SELECT p.*, c.name AS category_name FROM products p
       LEFT JOIN categories c ON c.id = p.category_id ${productConditions}
       ORDER BY ${productOrder[filters.sort]} LIMIT $6 OFFSET $7`,
      [...parameters, filters.limit, (filters.page - 1) * filters.limit],
    ),
    pool.query<{ total: number }>(`SELECT count(*)::integer AS total FROM products p ${productConditions}`, parameters),
  ])
  response.json({ items: items.rows, total: count.rows[0]?.total ?? 0, page: filters.page, limit: filters.limit })
})

router.get('/products/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query(
    `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = $1 AND p.organization_id = $2`,
    [id, response.locals.organization.id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Product not found')
  response.json(result.rows[0])
})

router.post('/products', async (request, response) => {
  const product = productInput.parse(request.body)
  const result = await pool.query(
    `INSERT INTO products (sku, name, description, category_id, price_cents, cost_cents, low_stock_threshold, organization_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [product.sku, product.name, product.description, product.category_id, product.price_cents,
      product.cost_cents, product.low_stock_threshold, response.locals.organization.id],
  )
  response.status(201).json(result.rows[0])
})

router.put('/products/:id', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const product = productInput.parse(request.body)
  const result = await pool.query(
    `UPDATE products SET sku = $2, name = $3, description = $4, category_id = $5,
       price_cents = $6, cost_cents = $7, low_stock_threshold = $8, updated_at = now()
     WHERE id = $1 AND archived_at IS NULL AND organization_id = $9 RETURNING *`,
    [id, product.sku, product.name, product.description, product.category_id,
      product.price_cents, product.cost_cents, product.low_stock_threshold, response.locals.organization.id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Active product not found')
  response.json(result.rows[0])
})

router.post('/products/:id/archive', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const result = await pool.query(
    `UPDATE products SET updated_at = CASE WHEN archived_at IS NULL THEN now() ELSE updated_at END,
       archived_at = coalesce(archived_at, now()) WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, response.locals.organization.id],
  )
  if (!result.rowCount) throw new http.HttpError(404, 'Product not found')
  response.json(result.rows[0])
})

router.get('/products/:id/movements', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const filters = z.object(http.pagination).parse(request.query)
  const scope = [id, response.locals.organization.id]
  const product = await pool.query('SELECT id FROM products WHERE id = $1 AND organization_id = $2', scope)
  if (!product.rowCount) throw new http.HttpError(404, 'Product not found')
  const [items, count] = await Promise.all([
    pool.query(`SELECT * FROM stock_movements WHERE product_id = $1 AND organization_id = $2
                ORDER BY id DESC LIMIT $3 OFFSET $4`, [...scope, filters.limit, (filters.page - 1) * filters.limit]),
    pool.query<{ total: number }>(
      'SELECT count(*)::integer AS total FROM stock_movements WHERE product_id = $1 AND organization_id = $2', scope),
  ])
  response.json({ items: items.rows, total: count.rows[0]?.total ?? 0, page: filters.page, limit: filters.limit })
})

router.post('/products/:id/movements', async (request, response) => {
  const id = http.id.parse(request.params.id)
  const input = movementInput.parse(request.body)
  const organizationId = response.locals.organization.id
  const movement = await transaction(async (client) => {
    const result = await client.query<{ id: number; sku: string; quantity: number; archived_at: Date | null }>(
      'SELECT id, sku, quantity, archived_at FROM products WHERE id = $1 AND organization_id = $2 FOR UPDATE',
      [id, organizationId],
    )
    const product = result.rows[0]
    if (!product) throw new http.HttpError(404, 'Product not found')
    if (product.archived_at && input.kind !== 'adjustment') {
      throw new http.HttpError(409, 'Use a stock adjustment for an archived product')
    }
    const recorded = await inventory.recordStockChange(client, organizationId, product, input.quantity_delta, input.kind, input.note)
    const actions = { receipt: 'Received stock', issue: 'Issued stock', adjustment: 'Adjusted stock' }
    const change = input.quantity_delta > 0 ? '+' + input.quantity_delta : String(input.quantity_delta)
    await activity.record(client, response.locals, actions[input.kind], 'product', id,
      product.sku + ' · ' + change + ' (balance ' + recorded.quantity_after + ')')
    return recorded
  })
  response.status(201).json(movement)
})

export = router
