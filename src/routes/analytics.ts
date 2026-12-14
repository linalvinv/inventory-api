import express = require('express')
import z = require('zod')
import pool = require('../config/database')

const router = express.Router()
const filters = z.object({ days: z.enum(['7', '30', '90']).default('30') })
const salesPeriod = "organization_id = $1 AND status = 'finalized' AND finalized_at >= now() - ($2::integer * interval '1 day')"

router.get('/analytics', async (request, response) => {
  const days = Number(filters.parse(request.query).days)
  const organizationId = response.locals.organization.id
  const period = [organizationId, days]
  const [sales, stock, products, categories, categoryStock, trend] = await Promise.all([
    pool.query(
      `WITH eligible AS (SELECT * FROM invoices WHERE ${salesPeriod}),
       items AS (
         SELECT coalesce(sum(li.quantity), 0) AS units,
           coalesce(sum(li.unit_cost_cents::bigint * li.quantity), 0) AS cost
         FROM invoice_items li JOIN eligible e ON e.id = li.invoice_id
       )
       SELECT count(*)::integer AS invoices, (SELECT units::text FROM items) AS units,
         coalesce(sum(subtotal_cents - discount_cents), 0)::text AS net_sales_cents,
         (coalesce(sum(subtotal_cents - discount_cents), 0) - (SELECT cost FROM items))::text AS gross_profit_cents
       FROM eligible`,
      period,
    ),
    pool.query(
      `SELECT coalesce(sum(cost_cents::bigint * quantity), 0)::text AS inventory_value_cents,
         count(*) FILTER (WHERE archived_at IS NULL AND quantity <= low_stock_threshold)::integer AS low_stock,
         count(*) FILTER (WHERE archived_at IS NULL AND quantity = 0)::integer AS out_of_stock,
         count(*) FILTER (WHERE archived_at IS NULL)::integer AS active_products
       FROM products WHERE organization_id = $1`,
      [organizationId],
    ),
    pool.query(
      `WITH eligible AS (SELECT id FROM invoices WHERE ${salesPeriod}),
       sold AS (
         SELECT li.product_id, sum(li.quantity) AS units,
           sum(li.unit_price_cents::bigint * li.quantity) AS line_sales
         FROM invoice_items li JOIN eligible e ON e.id = li.invoice_id GROUP BY li.product_id
       )
       SELECT p.id, p.name, p.sku, p.quantity, p.archived_at, coalesce(sold.units, 0)::text AS units,
         coalesce(sold.line_sales, 0)::text AS line_sales_cents,
         count(*) FILTER (WHERE sold.units IS NULL AND p.archived_at IS NULL) OVER ()::integer AS no_recent_sales
       FROM products p LEFT JOIN sold ON sold.product_id = p.id
       WHERE p.organization_id = $1 AND (p.archived_at IS NULL OR sold.units IS NOT NULL)
       ORDER BY coalesce(sold.units, 0) DESC, lower(p.name), p.id LIMIT 100`,
      period,
    ),
    pool.query(
      `WITH eligible AS (SELECT id FROM invoices WHERE ${salesPeriod})
       SELECT li.category_name, sum(li.quantity)::text AS units,
         sum(li.unit_price_cents::bigint * li.quantity)::text AS line_sales_cents
       FROM invoice_items li JOIN eligible e ON e.id = li.invoice_id
       GROUP BY li.category_name ORDER BY sum(li.unit_price_cents::bigint * li.quantity) DESC`,
      period,
    ),
    pool.query(
      `SELECT c.name AS category_name, sum(p.quantity)::text AS units
       FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
       WHERE p.organization_id = $1 AND p.archived_at IS NULL
       GROUP BY c.id, c.name ORDER BY sum(p.quantity) DESC, lower(c.name)`,
      [organizationId],
    ),
    pool.query(
      `SELECT finalized_at::date::text AS day, sum(subtotal_cents - discount_cents)::text AS net_sales_cents
       FROM invoices WHERE ${salesPeriod} GROUP BY finalized_at::date ORDER BY finalized_at::date`,
      period,
    ),
  ])

  response.json({
    days,
    ...sales.rows[0],
    ...stock.rows[0],
    no_recent_sales: products.rows[0]?.no_recent_sales ?? 0,
    products: products.rows,
    categories: categories.rows,
    category_stock: categoryStock.rows,
    trend: trend.rows,
  })
})

export = router
