import { addActivity, dayMs, emptyBusiness } from './data'
import type { DemoBusiness } from './data'
import { recordMovement, saveCategory, saveProduct } from './inventory'
import { saveClient, saveLocation } from './clients'
import { finalizeInvoice, markPayment, saveDraft, voidInvoice } from './invoices'
import type { Product } from '../models'

function dateAgo(days: number) {
  return new Date(Date.now() - days * dayMs).toISOString()
}

function stockItem(
  business: DemoBusiness, sku: string, name: string, category_id: number,
  price_cents: number, cost_cents: number, low_stock_threshold: number, openingStock: number,
) {
  const product = saveProduct(business, {
    sku, name, category_id, price_cents, cost_cents, low_stock_threshold, description: '',
  })
  recordMovement(business, product, { kind: 'receipt', quantity_delta: openingStock, note: 'Opening delivery' }, null, dateAgo(28))
  return product
}

function sale(
  business: DemoBusiness, clientId: number | null, days: number,
  lines: Array<[Product, number]>, status: 'paid' | 'unpaid' | 'draft' | 'void', locationId: number | null = null,
) {
  const at = dateAgo(days)
  const invoice = saveDraft(business, {
    client_id: clientId, client_location_id: locationId, discount_cents: 0, tax_bps: 800,
    items: lines.map(([product, quantity]) => ({ product_id: product.id, quantity, unit_price_cents: product.price_cents })),
  }, undefined, at)
  if (status !== 'draft') finalizeInvoice(business, invoice, at)
  if (status === 'paid') markPayment(invoice, 'paid')
  if (status === 'void') voidInvoice(invoice, 'Sample duplicate order')
  return invoice
}

export function seedBusinesses(): DemoBusiness[] {
  const northline = emptyBusiness({ id: 1, name: 'Northline Supply', role: 'admin' })
  const paper = saveCategory(northline, 'Paper goods').id
  const writing = saveCategory(northline, 'Writing tools').id
  const accessories = saveCategory(northline, 'Accessories').id

  const notebook = stockItem(northline, 'NB-101', 'Field Notebook', paper, 1200, 450, 6, 34)
  const pen = stockItem(northline, 'PN-204', 'Brass Pen', writing, 1800, 800, 5, 10)
  const planner = stockItem(northline, 'PL-307', 'Desk Planner', paper, 2200, 920, 4, 2)
  const pouch = stockItem(northline, 'PC-405', 'Canvas Pouch', accessories, 1600, 645, 4, 20)
  stockItem(northline, 'ST-010', 'Desk Tray', accessories, 2400, 1050, 3, 8).archived_at = dateAgo(5)

  const restaurant = saveClient(northline, {
    name: 'Harbor Table Restaurants', contact_name: 'Jordan Lee', email: 'accounts@harbortable.example',
    additional_emails: ['purchasing@harbortable.example'], phone: '503-555-0100',
    billing_address: '24 Market Street, Suite 200\nPortland, OR 97201',
  })
  const pearl = saveLocation(northline, restaurant, {
    name: 'Pearl District', contact_name: 'Morgan Ellis', email: 'pearl@harbortable.example',
    additional_emails: ['pearl-orders@harbortable.example'], phone: '503-555-0101',
    billing_address: '1140 NW Harbor Avenue\nPortland, OR 97209',
  })
  const sellwood = saveLocation(northline, restaurant, {
    name: 'Sellwood', contact_name: 'Casey Chen', email: 'sellwood@harbortable.example',
    phone: '503-555-0102', billing_address: '807 SE Alderbank Street\nPortland, OR 97202',
  })
  const studio = saveClient(northline, {
    name: 'Morrow Design Studio', contact_name: 'Taylor Ames', email: 'taylor@example.test',
  })
  saveClient(northline, { name: 'Evergreen Pop-up' }).archived_at = dateAgo(2)

  const paid = sale(northline, restaurant.id, 19, [[notebook, 8], [pouch, 1]], 'paid', pearl.id)
  sale(northline, studio.id, 10, [[notebook, 1], [pen, 4]], 'paid')
  const finalized = sale(northline, restaurant.id, 4, [[planner, 2], [pen, 2]], 'unpaid', sellwood.id)
  sale(northline, null, 3, [[notebook, 1]], 'void')
  sale(northline, null, 1, [[pouch, 3]], 'paid')
  sale(northline, studio.id, 0, [[notebook, 2], [pen, 1]], 'draft')

  northline.members.push({ id: 2, email: 'manager@example.test', role: 'admin' },
    { id: 3, email: 'teammate@example.test', role: 'user' })
  northline.invitations.push({ id: northline.nextInvitationId++, email: 'newhire@example.test',
    role: 'user', expires_at: dateAgo(-6) })
  addActivity(northline, 'Received stock', 'product', notebook.id, 'NB-101 · +34 (balance 34)', 3, dateAgo(28))
  addActivity(northline, 'Marked invoice paid', 'invoice', paid.id, 'Invoice #' + paid.id, 2, dateAgo(18))
  addActivity(northline, 'Finalized invoice', 'invoice', finalized.id, 'Invoice #' + finalized.id, 3, dateAgo(4))
  addActivity(northline, 'Invited member', 'invitation', 1, 'newhire@example.test · user', 2, dateAgo(1))

  const fern = emptyBusiness({ id: 2, name: 'Fern & Field', role: 'user' })
  const garden = saveCategory(fern, 'Garden supplies').id
  const pots = saveCategory(fern, 'Planters').id
  const trowel = stockItem(fern, 'TR-101', 'Hand Trowel', garden, 1450, 620, 4, 18)
  const planter = stockItem(fern, 'FP-204', 'Clay Planter', pots, 1900, 720, 6, 9)
  stockItem(fern, 'SG-307', 'Garden Twine', garden, 550, 200, 5, 28)

  const nursery = saveClient(fern, { name: 'June Street Nursery', contact_name: 'Avery Cole', email: 'avery@example.test' })
  sale(fern, nursery.id, 12, [[trowel, 4], [planter, 3]], 'paid')
  sale(fern, null, 2, [[planter, 2]], 'paid')
  fern.members.push({ id: 2, email: 'owner@example.test', role: 'admin' })
  return [northline, fern]
}
