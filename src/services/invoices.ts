import type { PoolClient } from 'pg'
import http = require('../middleware/http')
import inventory = require('./inventory')
import transaction = require('./transaction')

type Line = { product_id: number; quantity: number; unit_price_cents: number }
type Draft = { client_id: number | null; discount_cents: number; tax_bps: number; items: Line[] }
type Invoice = { id: number; status: 'draft' | 'finalized' | 'void'; client_id: number | null }
type LockedProduct = {
  id: number
  sku: string
  name: string
  cost_cents: number
  quantity: number
  archived_at: Date | null
  category_name: string | null
}

async function lockInvoice(client: PoolClient, id: number) {
  const result = await client.query<Invoice>('SELECT id, status, client_id FROM invoices WHERE id = $1 FOR UPDATE', [id])
  const invoice = result.rows[0]
  if (!invoice) throw new http.HttpError(404, 'Invoice not found')
  return invoice
}

async function findClientSnapshot(client: PoolClient, id: number | null) {
  if (id === null) return null
  const result = await client.query(
    `SELECT name, contact_name, email, phone, billing_address FROM clients
     WHERE id = $1 AND archived_at IS NULL FOR SHARE`,
    [id],
  )
  const customer = result.rows[0]
  if (!customer) throw new http.HttpError(409, 'Select an active client or use a walk-in invoice')
  return customer
}

function calculateTotals(draft: Draft) {
  const subtotal = draft.items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unit_price_cents), 0n)
  const discount = BigInt(draft.discount_cents)
  if (discount > subtotal) throw new http.HttpError(400, 'Discount cannot exceed the subtotal')
  const taxable = subtotal - discount
  const tax = (taxable * BigInt(draft.tax_bps) + 5_000n) / 10_000n
  return { subtotal, discount, tax, total: taxable + tax }
}

async function saveDraft(input: Draft, id: number | null) {
  const totals = calculateTotals(input)

  return transaction(async (client) => {
    if (id !== null && (await lockInvoice(client, id)).status !== 'draft') {
      throw new http.HttpError(409, 'Only draft invoices can be edited')
    }
    await findClientSnapshot(client, input.client_id)
    const productIds = input.items.map((item) => item.product_id)
    const products = await client.query(
      'SELECT id FROM products WHERE id = ANY($1::integer[]) AND archived_at IS NULL ORDER BY id FOR SHARE',
      [productIds],
    )
    if (products.rowCount !== productIds.length) {
      throw new http.HttpError(409, 'Every line must refer to a different active product')
    }

    const values = [input.client_id, totals.subtotal, totals.discount, input.tax_bps, totals.tax, totals.total]
    if (id === null) {
      const created = await client.query<{ id: number }>(
        `INSERT INTO invoices (client_id, subtotal_cents, discount_cents, tax_bps, tax_cents, total_cents)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        values,
      )
      id = created.rows[0]!.id
    } else {
      await client.query(
        `UPDATE invoices SET client_id = $1, subtotal_cents = $2, discount_cents = $3,
           tax_bps = $4, tax_cents = $5, total_cents = $6, updated_at = now() WHERE id = $7`,
        [...values, id],
      )
      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id])
    }
    for (const item of input.items) {
      await client.query(
        `INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4)`,
        [id, item.product_id, item.quantity, item.unit_price_cents],
      )
    }
    return id
  })
}

async function finalizeInvoice(id: number) {
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, id)
    if (invoice.status === 'finalized') return
    if (invoice.status !== 'draft') throw new http.HttpError(409, 'Only a draft invoice can be finalized')

    const snapshot = await findClientSnapshot(client, invoice.client_id)
    const { rows: items } = await client.query<Line>(
      'SELECT product_id, quantity, unit_price_cents FROM invoice_items WHERE invoice_id = $1 ORDER BY product_id',
      [id],
    )
    if (!items.length) throw new http.HttpError(409, 'Add at least one line before finalizing')

    const products = await client.query<LockedProduct>(
      `SELECT p.id, p.sku, p.name, p.cost_cents, p.quantity, p.archived_at, c.name AS category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ANY($1::integer[]) ORDER BY p.id FOR UPDATE OF p`,
      [items.map((item) => item.product_id)],
    )
    const productsById = new Map(products.rows.map((product) => [product.id, product]))

    for (const item of items) {
      const product = productsById.get(item.product_id)
      if (!product || product.archived_at) throw new http.HttpError(409, 'An invoice product is archived or missing')
      if (product.quantity < item.quantity) throw new http.HttpError(409, 'Insufficient stock for ' + product.sku)

      await inventory.recordStockChange(client, product, -item.quantity, 'sale', 'Invoice #' + id, id)
      await client.query(
        `UPDATE invoice_items SET unit_cost_cents = $3, product_sku = $4, product_name = $5, category_name = $6
         WHERE invoice_id = $1 AND product_id = $2`,
        [id, product.id, product.cost_cents, product.sku, product.name, product.category_name],
      )
    }

    await client.query(
      `UPDATE invoices SET status = 'finalized', finalized_at = now(), updated_at = now(), client_snapshot = $2
       WHERE id = $1`,
      [id, snapshot],
    )
  })
}

async function markPayment(id: number, status: 'paid' | 'unpaid') {
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, id)
    if (invoice.status === 'void') throw new http.HttpError(409, 'Cannot change payment status for a void invoice')
    await client.query(
      'UPDATE invoices SET payment_status = $2, updated_at = now() WHERE id = $1',
      [id, status],
    )
  })
}

async function voidInvoice(id: number, reason: string) {
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, id)
    if (invoice.status === 'void') return
    if (invoice.status !== 'finalized') throw new http.HttpError(409, 'Only finalized invoices can be voided')
    await client.query(
      "UPDATE invoices SET status = 'void', voided_at = now(), void_reason = $2, updated_at = now() WHERE id = $1",
      [id, reason],
    )
  })
}

export = { saveDraft, finalizeInvoice, markPayment, voidInvoice }
