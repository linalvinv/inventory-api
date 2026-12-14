import type { PoolClient } from 'pg'
import type { ActivityActor } from '../models'
import activity = require('./activity')
import http = require('../middleware/http')
import inventory = require('./inventory')
import transaction = require('./transaction')

type Line = { product_id: number; quantity: number; unit_price_cents: number }
type Draft = {
  client_id: number | null
  client_location_id?: number | null | undefined
  discount_cents: number
  tax_bps: number
  items: Line[]
}
type Invoice = {
  id: number
  status: 'draft' | 'finalized' | 'void'
  payment_status: 'paid' | 'unpaid'
  client_id: number | null
  client_location_id: number | null
}
type LockedProduct = {
  id: number
  sku: string
  name: string
  cost_cents: number
  quantity: number
  archived_at: Date | null
  category_name: string | null
}

async function lockInvoice(client: PoolClient, organizationId: number, id: number) {
  const result = await client.query<Invoice>(
    `SELECT id, status, payment_status, client_id, client_location_id
     FROM invoices WHERE id = $1 AND organization_id = $2 FOR UPDATE`, [id, organizationId],
  )
  const invoice = result.rows[0]
  if (!invoice) throw new http.HttpError(404, 'Invoice not found')
  return invoice
}

async function findClientSnapshot(client: PoolClient, organizationId: number, id: number | null, locationId: number | null) {
  if (id === null) {
    if (locationId !== null) throw new http.HttpError(409, 'Select a client before choosing a location')
    return null
  }
  const result = await client.query(
    `SELECT name, contact_name, email, additional_emails, phone, billing_address FROM clients
     WHERE id = $1 AND organization_id = $2 AND archived_at IS NULL FOR SHARE`,
    [id, organizationId],
  )
  const customer = result.rows[0]
  if (!customer) throw new http.HttpError(409, 'Select an active client or use a walk-in invoice')
  if (locationId === null) return customer

  const location = await client.query(
    `SELECT name AS location_name, contact_name, email, additional_emails, phone, billing_address
     FROM client_locations WHERE id = $1 AND client_id = $2 AND organization_id = $3 AND archived_at IS NULL
     FOR SHARE`, [locationId, id, organizationId],
  )
  if (!location.rowCount) throw new http.HttpError(409, 'Select an active location for this client or use main billing details')
  return { ...customer, ...location.rows[0] }
}

function calculateTotals(draft: Draft) {
  const subtotal = draft.items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unit_price_cents), 0n)
  const discount = BigInt(draft.discount_cents)
  if (discount > subtotal) throw new http.HttpError(400, 'Discount cannot exceed the subtotal')
  const taxable = subtotal - discount
  const tax = (taxable * BigInt(draft.tax_bps) + 5_000n) / 10_000n
  return { subtotal, discount, tax, total: taxable + tax }
}

async function saveDraft(actor: ActivityActor, input: Draft, id: number | null) {
  const organizationId = actor.organization.id
  const totals = calculateTotals(input)

  return transaction(async (client) => {
    const invoice = id === null ? null : await lockInvoice(client, organizationId, id)
    if (invoice && invoice.status !== 'draft') {
      throw new http.HttpError(409, 'Only draft invoices can be edited')
    }
    const locationId = input.client_location_id === undefined && invoice?.client_id === input.client_id
      ? invoice.client_location_id : input.client_location_id ?? null
    await findClientSnapshot(client, organizationId, input.client_id, locationId)
    const productIds = input.items.map((item) => item.product_id)
    const products = await client.query(
      `SELECT id FROM products WHERE id = ANY($1::integer[]) AND organization_id = $2 AND archived_at IS NULL
       ORDER BY id FOR SHARE`, [productIds, organizationId],
    )
    if (products.rowCount !== productIds.length) {
      throw new http.HttpError(409, 'Every line must refer to a different active product')
    }

    const values = [input.client_id, locationId, totals.subtotal, totals.discount, input.tax_bps, totals.tax, totals.total, organizationId]
    if (id === null) {
      const created = await client.query<{ id: number }>(
        `INSERT INTO invoices (client_id, client_location_id, subtotal_cents, discount_cents, tax_bps, tax_cents, total_cents, organization_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        values,
      )
      id = created.rows[0]!.id
    } else {
      await client.query(
        `UPDATE invoices SET client_id = $1, client_location_id = $2, subtotal_cents = $3, discount_cents = $4,
           tax_bps = $5, tax_cents = $6, total_cents = $7, updated_at = now() WHERE id = $9 AND organization_id = $8`,
        [...values, id],
      )
      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1 AND organization_id = $2', [id, organizationId])
    }
    for (const item of input.items) {
      await client.query(
        `INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price_cents, organization_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, item.product_id, item.quantity, item.unit_price_cents, organizationId],
      )
    }
    await activity.record(client, actor, invoice ? 'Updated invoice draft' : 'Created invoice draft', 'invoice', id, 'Invoice #' + id)
    return id
  })
}

async function finalizeInvoice(actor: ActivityActor, id: number) {
  const organizationId = actor.organization.id
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, organizationId, id)
    if (invoice.status === 'finalized') return
    if (invoice.status !== 'draft') throw new http.HttpError(409, 'Only a draft invoice can be finalized')

    const snapshot = await findClientSnapshot(client, organizationId, invoice.client_id, invoice.client_location_id)
    const { rows: items } = await client.query<Line>(
      `SELECT product_id, quantity, unit_price_cents FROM invoice_items
       WHERE invoice_id = $1 AND organization_id = $2 ORDER BY product_id`, [id, organizationId],
    )
    if (!items.length) throw new http.HttpError(409, 'Add at least one line before finalizing')

    const products = await client.query<LockedProduct>(
      `SELECT p.id, p.sku, p.name, p.cost_cents, p.quantity, p.archived_at, c.name AS category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ANY($1::integer[]) AND p.organization_id = $2 ORDER BY p.id FOR UPDATE OF p`,
      [items.map((item) => item.product_id), organizationId],
    )
    const productsById = new Map(products.rows.map((product) => [product.id, product]))

    for (const item of items) {
      const product = productsById.get(item.product_id)
      if (!product || product.archived_at) throw new http.HttpError(409, 'An invoice product is archived or missing')
      if (product.quantity < item.quantity) throw new http.HttpError(409, 'Insufficient stock for ' + product.sku)

      await inventory.recordStockChange(client, organizationId, product, -item.quantity, 'sale', 'Invoice #' + id, id)
      await client.query(
        `UPDATE invoice_items SET unit_cost_cents = $3, product_sku = $4, product_name = $5, category_name = $6
         WHERE invoice_id = $1 AND product_id = $2 AND organization_id = $7`,
        [id, product.id, product.cost_cents, product.sku, product.name, product.category_name, organizationId],
      )
    }

    await client.query(
      `UPDATE invoices SET status = 'finalized', finalized_at = now(), updated_at = now(), client_snapshot = $2
       WHERE id = $1 AND organization_id = $3`,
      [id, snapshot, organizationId],
    )
    await activity.record(client, actor, 'Finalized invoice', 'invoice', id, 'Invoice #' + id)
  })
}

async function markPayment(actor: ActivityActor, id: number, status: 'paid' | 'unpaid') {
  const organizationId = actor.organization.id
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, organizationId, id)
    if (invoice.status === 'void') throw new http.HttpError(409, 'Cannot change payment status for a void invoice')
    if (invoice.payment_status === status) return
    await client.query(
      'UPDATE invoices SET payment_status = $2, updated_at = now() WHERE id = $1 AND organization_id = $3',
      [id, status, organizationId],
    )
    await activity.record(client, actor, 'Marked invoice ' + status, 'invoice', id, 'Invoice #' + id)
  })
}

async function voidInvoice(actor: ActivityActor, id: number, reason: string) {
  const organizationId = actor.organization.id
  return transaction(async (client) => {
    const invoice = await lockInvoice(client, organizationId, id)
    if (invoice.status === 'void') return
    if (invoice.status !== 'finalized') throw new http.HttpError(409, 'Only finalized invoices can be voided')
    await client.query(
      `UPDATE invoices SET status = 'void', voided_at = now(), void_reason = $2, updated_at = now()
       WHERE id = $1 AND organization_id = $3`, [id, reason, organizationId],
    )
    await activity.record(client, actor, 'Voided invoice', 'invoice', id, 'Invoice #' + id)
  })
}

export = { saveDraft, finalizeInvoice, markPayment, voidInvoice }
