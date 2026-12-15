import type { Client, ClientLocation, Member, Movement, Product } from '../models'
import { saveClient, saveLocation } from './clients'
import { addActivity, dayMs, demoUser, emptyBusiness, nextId } from './data'
import { recordMovement, saveCategory, saveProduct } from './inventory'
import { finalizeInvoice, markPayment, saveDraft, voidInvoice } from './invoices'

type Buyer = Client | ClientLocation
type OrderState = 'draft' | 'prepaid draft' | 'paid' | 'unpaid' | 'void' | 'paid void'
type StockChange = Exclude<Movement['kind'], 'sale'>
const stockActions = { receipt: 'Received stock', issue: 'Issued stock', adjustment: 'Adjusted stock' }
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

// Anchor the history to local business hours on past calendar days, even across DST changes.
export function scenario(id: number, name: string, areaCode: string, team: [string, string, string, string]) {
  const business = emptyBusiness({ id, name, role: 'admin' })
  const today = new Date()
  function at(daysAgo: number, hour: number, minute: number) {
    const date = new Date(today)
    date.setDate(today.getDate() - daysAgo)
    date.setHours(hour, minute, 0, 0)
    return date.toISOString()
  }

  const owner = demoUser.id
  function invite(email: string, role: Member['role'], daysAgo: number, sender: number) {
    const invitationId = business.nextInvitationId++
    const sent = at(daysAgo, 9 + invitationId, 8 * id + invitationId)
    addActivity(business, 'Invited member', 'invitation', invitationId, email + ' · ' + role, sender, sent)
    return { id: invitationId, email, role, expires_at: new Date(Date.parse(sent) + 7 * dayMs).toISOString() }
  }

  function join(email: string, role: Member['role'], daysAgo: number, sender: number) {
    invite(email, role, daysAgo, sender)
    const memberId = nextId(business.members)
    business.members.push({ id: memberId, email, role })
    addActivity(business, 'Joined business', 'member', memberId, 'Accepted invitation as ' + role,
      memberId, at(daysAgo, 14, memberId * 9))
    return memberId
  }

  const manager = join(team[0], 'admin', 108, owner)
  const sales = join(team[1], 'user', 105, manager)
  const receiving = join(team[2], 'user', 102, owner)
  business.invitations.push(invite(team[3], 'user', id, manager))

  function stock(product: Product, kind: StockChange, delta: number, note: string, time: string) {
    const movement = recordMovement(business, product, { kind, quantity_delta: delta, note }, null, time)
    const change = delta > 0 ? '+' + delta : String(delta)
    addActivity(business, stockActions[kind], 'product', product.id,
      `${product.sku} · ${change} (balance ${movement.quantity_after}) · ${note}`, receiving, time)
  }

  function product(sku: string, name: string, categoryName: string, price_cents: number, cost_cents: number,
    low_stock_threshold: number, opening: number, description: string) {
    const category = business.categories.find((item) => item.name === categoryName) ?? saveCategory(business, categoryName)
    const item = saveProduct(business, {
      sku, name, category_id: category.id, price_cents, cost_cents, low_stock_threshold, description,
    })
    const day = 99 - item.id
    addActivity(business, 'Added product', 'product', item.id, sku + ' · ' + name, manager, at(day, 8, item.id * 4))
    stock(item, 'receipt', opening, 'Opening delivery · ' + name, at(day, 10, item.id * 5))
    return item
  }

  let phoneNumber = 100 + (id - 1) * 20
  function contact(name: string, contact_name: string, email: string, billing_address: string, notes: string,
    ...additional_emails: string[]) {
    return { name, contact_name, email, billing_address, notes, additional_emails, phone: areaCode + '-555-0' + phoneNumber++ }
  }

  function client(days: number, ...fields: Parameters<typeof contact>) {
    const item = saveClient(business, contact(...fields))
    addActivity(business, 'Added client', 'client', item.id, item.name + ' · ' + item.contact_name,
      sales, at(days, 9, item.id * 6))
    return item
  }

  function location(days: number, parent: Client, ...fields: Parameters<typeof contact>) {
    const item = saveLocation(business, parent, contact(...fields))
    addActivity(business, 'Added client location', 'client', parent.id, parent.name + ' · ' + item.name,
      sales, at(days, 13, item.id * 7))
    return item
  }

  function archive(days: number, item: Buyer | Product) {
    item.archived_at = at(days, 16, item.id * 3)
    if ('sku' in item) {
      addActivity(business, 'Archived product', 'product', item.id, item.sku + ' · ' + item.name, manager, item.archived_at)
    } else if ('client_id' in item) {
      addActivity(business, 'Archived client location', 'client', item.client_id, item.name, manager, item.archived_at)
    } else {
      addActivity(business, 'Archived client', 'client', item.id, item.name, manager, item.archived_at)
    }
  }

  // Enter orders and manual stock movements oldest first so every running balance is accurate.
  function order(days: number, buyer: Buyer | null, state: OrderState, lines: Array<[Product, number]>,
    { discount = 0, tax = 0, reason = '' }: { discount?: number; tax?: number; reason?: string } = {}) {
    const branch = buyer && 'client_id' in buyer ? buyer : null
    const number = nextId(business.invoices)
    const hour = 8 + (number * 5 + id) % 7
    const minute = (number * 17 + id * 11) % 45
    const clerk = number % 3 === 0 ? owner : sales
    const invoice = saveDraft(business, {
      client_id: branch?.client_id ?? buyer?.id ?? null, client_location_id: branch?.id ?? null,
      discount_cents: discount, tax_bps: tax,
      items: lines.map(([product, quantity]) => ({ product_id: product.id, quantity, unit_price_cents: product.price_cents })),
    }, undefined, at(days, hour, minute))
    const detail = [`Invoice #${invoice.id}`, invoice.client_name ?? 'Walk-in', branch?.name,
      usd.format(Number(invoice.total_cents) / 100)].filter(Boolean).join(' · ')
    addActivity(business, 'Created invoice draft', 'invoice', invoice.id, detail, clerk, invoice.created_at)
    if (state !== 'draft' && state !== 'prepaid draft') {
      const finalized = at(days, hour, minute + 12)
      finalizeInvoice(business, invoice, finalized)
      addActivity(business, 'Finalized invoice', 'invoice', invoice.id, detail, clerk, finalized)
    }
    if (state === 'paid' || state === 'prepaid draft' || state === 'paid void') {
      markPayment(invoice, 'paid')
      const onAccount = buyer && state === 'paid' && days > 7
      const paid = onAccount ? at(days - 5, 15, minute) : at(days, hour, minute + 18)
      addActivity(business, 'Marked invoice paid', 'invoice', invoice.id, detail, number % 2 ? manager : owner, paid)
    }
    if (state === 'void' || state === 'paid void') {
      voidInvoice(invoice, reason)
      addActivity(business, 'Voided invoice', 'invoice', invoice.id, detail + ' · ' + reason, manager, at(days, hour + 1, minute))
      lines.forEach(([product, quantity], index) => {
        stock(product, 'adjustment', quantity, 'Restocked · void invoice #' + invoice.id, at(days, hour + 1, minute + 8 + index))
      })
    }
  }

  return { business, at, product, stock, client, location, archive, order }
}
