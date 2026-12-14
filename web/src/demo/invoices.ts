import type { Client, ClientLocation, Product } from '../models'
import type { DemoBusiness, DemoInvoice, DemoLine } from './data'
import { findRecord, matchesSearch, nextId, page } from './data'
import { recordMovement } from './inventory'

type SaleLine = Pick<DemoLine, 'product_id' | 'quantity' | 'unit_price_cents'>
type DraftInput = {
  client_id: number | null
  client_location_id?: number | null
  discount_cents: number
  tax_bps: number
  items: SaleLine[]
}

function getClient(business: DemoBusiness, id: number | null) {
  return id === null ? null : business.clients.find((client) => client.id === id) ?? null
}

function getLocation(business: DemoBusiness, clientId: number | null, id: number | null) {
  return id === null ? null : business.locations.find((item) => item.id === id && item.client_id === clientId) ?? null
}

function billingContact(business: DemoBusiness, clientId: number | null, locationId: number | null) {
  const client = getClient(business, clientId)
  if (clientId !== null && (!client || client.archived_at)) throw new Error('Select an active client or use a walk-in invoice')
  if (clientId === null && locationId !== null) throw new Error('Select a client before choosing a location')
  const location = getLocation(business, clientId, locationId)
  if (locationId !== null && (!location || location.archived_at)) {
    throw new Error('Select an active location for this client or use main billing details')
  }
  return { client, location }
}

function billTo(client: Client | null, location: ClientLocation | null) {
  if (!client) return null
  const { contact_name, email, additional_emails, phone, billing_address } = location ?? client
  return { name: client.name, ...(location && { location_name: location.name }),
    contact_name, email, additional_emails, phone, billing_address }
}

function withProduct(line: SaleLine, product: Product): DemoLine {
  return { ...line, product_name: product.name, product_sku: product.sku,
    unit_cost_cents: product.cost_cents, category_name: product.category_name }
}

export function viewInvoice(business: DemoBusiness, invoice: DemoInvoice): DemoInvoice {
  if (invoice.status !== 'draft') return invoice
  return {
    ...invoice, client_name: getClient(business, invoice.client_id)?.name ?? null,
    client_location_name: getLocation(business, invoice.client_id, invoice.client_location_id)?.name ?? null,
    items: invoice.items.map((line) =>
      withProduct(line, findRecord(business.products, line.product_id, 'Product not found'))),
  }
}

function filteredInvoices(business: DemoBusiness, query: URLSearchParams, historyClientId?: number) {
  const status = query.get('status') ?? 'all'
  const payment = query.get('payment') ?? 'all'
  const clientId = historyClientId ?? (Number(query.get('client')) || null)
  const location = query.get('location')
  const locationId = location && location !== 'main' ? Number(location) : null
  const min = query.get('min_total_cents')
  const max = query.get('max_total_cents')
  const minTotal = min === null ? null : BigInt(min)
  const maxTotal = max === null ? null : BigInt(max)
  const sort = query.get('sort') ?? 'newest'
  return business.invoices.map((invoice) => viewInvoice(business, invoice))
    .filter((invoice) => (clientId === null || invoice.client_id === clientId)
      && (status === 'all' || invoice.status === status)
      && (payment === 'all' || invoice.payment_status === payment)
      && (location !== 'main' || invoice.client_location_id === null)
      && (locationId === null || invoice.client_location_id === locationId)
      && (minTotal === null || BigInt(invoice.total_cents) >= minTotal)
      && (maxTotal === null || BigInt(invoice.total_cents) <= maxTotal)
      && matchesSearch(query, String(invoice.id), invoice.client_name ?? '', invoice.client_location_name ?? ''))
    .sort((a, b) => {
      const newest = b.created_at.localeCompare(a.created_at) || b.id - a.id
      if (sort === 'oldest') return -newest
      if (sort === 'price_asc') return Number(BigInt(a.total_cents) - BigInt(b.total_cents)) || newest
      if (sort === 'price_desc') return Number(BigInt(b.total_cents) - BigInt(a.total_cents)) || newest
      return newest
    })
}

export function listInvoices(business: DemoBusiness, query: URLSearchParams) {
  return page(filteredInvoices(business, query), query)
}

export function clientHistory(business: DemoBusiness, id: number, query: URLSearchParams) {
  const invoices = filteredInvoices(business, query, id)
  const purchases = invoices.filter((item) => item.status === 'finalized')
  return {
    ...page(invoices, query),
    purchases: purchases.length,
    spending_cents: purchases.reduce((total, invoice) => total + BigInt(invoice.total_cents), 0n).toString(),
  }
}

export function saveDraft(business: DemoBusiness, input: DraftInput, id?: number, at = new Date().toISOString()) {
  const invoice = id === undefined ? undefined : findRecord(business.invoices, id, 'Invoice not found')
  if (invoice && invoice.status !== 'draft') throw new Error('Only draft invoices can be edited')
  const locationId = input.client_location_id === undefined && invoice?.client_id === input.client_id
    ? invoice.client_location_id : input.client_location_id ?? null
  const { client, location } = billingContact(business, input.client_id, locationId)
  if (input.items.length > 100 || new Set(input.items.map((item) => item.product_id)).size !== input.items.length) {
    throw new Error('Use one line per product and up to 100 items')
  }
  const items = input.items.map((line) => {
    const product = findRecord(business.products, line.product_id, 'Product not found')
    if (product.archived_at) throw new Error('Every line must refer to an active product')
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100_000
      || !Number.isInteger(line.unit_price_cents) || line.unit_price_cents < 0 || line.unit_price_cents > 100_000_000) {
      throw new Error('Enter a valid quantity and unit price for each item')
    }
    return withProduct(line, product)
  })
  const subtotal = items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unit_price_cents), 0n)
  if (!Number.isInteger(input.discount_cents) || input.discount_cents < 0 || BigInt(input.discount_cents) > subtotal) {
    throw new Error('Discount must be between zero and the subtotal')
  }
  if (!Number.isInteger(input.tax_bps) || input.tax_bps < 0 || input.tax_bps > 10_000) {
    throw new Error('Tax rate must be between 0% and 100%')
  }
  const taxable = subtotal - BigInt(input.discount_cents)
  const tax = (taxable * BigInt(input.tax_bps) + 5_000n) / 10_000n
  const fields = {
    client_id: input.client_id, client_name: client?.name ?? null,
    client_location_id: locationId, client_location_name: location?.name ?? null, items,
    subtotal_cents: String(subtotal), discount_cents: String(input.discount_cents),
    tax_bps: input.tax_bps, tax_cents: String(tax), total_cents: String(taxable + tax),
  }
  if (invoice) return Object.assign(invoice, fields)

  const created: DemoInvoice = {
    ...fields, id: nextId(business.invoices), status: 'draft', payment_status: 'unpaid',
    client_snapshot: null, created_at: at, finalized_at: null, void_reason: null,
  }
  business.invoices.push(created)
  return created
}

export function finalizeInvoice(business: DemoBusiness, invoice: DemoInvoice, at = new Date().toISOString()) {
  if (invoice.status === 'finalized') return invoice
  if (invoice.status !== 'draft') throw new Error('Only a draft invoice can be finalized')
  if (!invoice.items.length) throw new Error('Add at least one line before finalizing')
  const { client, location } = billingContact(business, invoice.client_id, invoice.client_location_id)
  const sales = invoice.items.map((line) => {
    const product = findRecord(business.products, line.product_id, 'An invoice product is missing')
    if (product.archived_at) throw new Error('An invoice product is archived')
    if (product.quantity < line.quantity) throw new Error('Insufficient stock for ' + product.sku)
    return { product, line: withProduct(line, product) }
  })
  for (const { product, line } of sales) {
    recordMovement(business, product, { kind: 'sale', quantity_delta: -line.quantity, note: 'Invoice #' + invoice.id }, invoice.id, at)
  }
  invoice.status = 'finalized'
  invoice.finalized_at = at
  invoice.items = sales.map(({ line }) => line)
  invoice.client_snapshot = billTo(client, location)
  invoice.client_name = client?.name ?? null
  invoice.client_location_name = location?.name ?? null
  return invoice
}

export function markPayment(invoice: DemoInvoice, status: DemoInvoice['payment_status']) {
  if (invoice.status === 'void') throw new Error('Cannot change payment status for a void invoice')
  invoice.payment_status = status
  return invoice
}

export function voidInvoice(invoice: DemoInvoice, reason: string) {
  if (invoice.status === 'void') return invoice
  if (invoice.status !== 'finalized') throw new Error('Only finalized invoices can be voided')
  if (!reason.trim()) throw new Error('Enter a reason for voiding the invoice')
  invoice.status = 'void'
  invoice.void_reason = reason.trim()
  return invoice
}
