import type { Transport } from '../api'
import type { Invitation } from '../models'
import { byName, dayMs, emptyBusiness, findRecord, nextId, page } from './data'
import type { DemoBusiness } from './data'
import { listProducts, recordMovement, saveCategory, saveProduct } from './inventory'
import { listClients, listLocations, saveClient, saveLocation } from './clients'
import { clientHistory, finalizeInvoice, listInvoices, markPayment, saveDraft, viewInvoice, voidInvoice } from './invoices'
import { report } from './reports'
import { seedBusinesses } from './seed'

type Request = {
  method: Parameters<Transport>[1]
  body: object
  id: number | undefined
  action: string | undefined
  relatedId: number | undefined
  relatedAction: string | undefined
  query: URLSearchParams
}

function products(business: DemoBusiness, { method, body, id, action, query }: Request) {
  if (id === undefined) {
    if (method === 'GET') return listProducts(business, query)
    return saveProduct(business, body as Parameters<typeof saveProduct>[1])
  }
  const product = findRecord(business.products, id, 'Product not found')
  if (action === 'movements') {
    if (method === 'GET') return page(business.movements.filter((movement) => movement.product_id === id).reverse(), query)
    return recordMovement(business, product, body as Parameters<typeof recordMovement>[2])
  }
  if (action === 'archive') product.archived_at ??= new Date().toISOString()
  if (method === 'PUT') return saveProduct(business, body as Parameters<typeof saveProduct>[1], id)
  return product
}

function clients(business: DemoBusiness, { method, body, id, action, relatedId, relatedAction, query }: Request) {
  if (id === undefined) {
    if (method === 'GET') return listClients(business, query)
    return saveClient(business, body as Parameters<typeof saveClient>[1])
  }
  const client = findRecord(business.clients, id, 'Client not found')
  if (action === 'history') return clientHistory(business, id, query)
  if (action === 'locations') {
    if (method === 'GET') return { items: listLocations(business, id) }
    if (relatedAction === 'archive' && relatedId !== undefined) {
      if (client.archived_at) throw new Error('Active client not found')
      const location = findRecord(listLocations(business, id), relatedId, 'Location not found')
      location.archived_at ??= new Date().toISOString()
      return location
    }
    return saveLocation(business, client, body as Parameters<typeof saveLocation>[2], relatedId)
  }
  if (action === 'archive') client.archived_at ??= new Date().toISOString()
  if (method === 'PUT') return saveClient(business, body as Parameters<typeof saveClient>[1], id)
  return client
}

function invoices(business: DemoBusiness, { method, body, id, action, query }: Request) {
  if (method === 'GET') {
    if (id === undefined) return listInvoices(business, query)
    return viewInvoice(business, findRecord(business.invoices, id, 'Invoice not found'))
  }
  if (!action) return saveDraft(business, body as Parameters<typeof saveDraft>[1], id)
  if (id === undefined) throw new Error('Invoice not found')
  const invoice = findRecord(business.invoices, id, 'Invoice not found')
  switch (action) {
    case 'finalize': return finalizeInvoice(business, invoice)
    case 'payment': return markPayment(invoice, (body as { payment_status: typeof invoice.payment_status }).payment_status)
    case 'void': return voidInvoice(invoice, (body as { reason: string }).reason)
    default: throw new Error('Invoice action not found')
  }
}

function invitations(business: DemoBusiness, { method, body, id, action }: Request) {
  if (id === undefined) {
    const { email: address, role } = body as Pick<Invitation, 'email' | 'role'>
    const email = address.trim().toLowerCase()
    if (business.members.some((member) => member.email === email)) throw new Error('This email is already a member')
    const existing = business.invitations.findIndex((invite) => invite.email === email)
    const invite = { id: business.nextInvitationId++, email, role, expires_at: new Date(Date.now() + 7 * dayMs).toISOString() }
    if (existing < 0) business.invitations.push(invite)
    else business.invitations[existing] = invite
    return { token: 'demo' }
  }
  const invite = findRecord(business.invitations, id, 'Sample invitation not found')
  if (action === 'accept') business.members.push({ id: nextId(business.members), email: invite.email, role: invite.role })
  else if (method !== 'DELETE') throw new Error('Invitation action not found')
  business.invitations = business.invitations.filter((item) => item.id !== id)
  return { ok: true }
}

function route(business: DemoBusiness, resource: string | undefined, request: Request) {
  switch (resource) {
    case 'categories':
      if (request.method === 'GET') return { items: [...business.categories].sort(byName) }
      return saveCategory(business, (request.body as { name: string }).name, request.id)
    case 'products': return products(business, request)
    case 'clients': return clients(business, request)
    case 'invoices': return invoices(business, request)
    case 'analytics': return report(business, Number(request.query.get('days') ?? '30'))
    case 'members':
    case 'invitations':
      if (business.organization.role !== 'admin') throw new Error('Only business admins can manage members')
      if (resource === 'invitations') return invitations(business, request)
      return { members: business.members, invitations: business.invitations }
    default: throw new Error('Page not found in the demo')
  }
}

export function createDemoTransport(): Transport {
  const businesses = seedBusinesses()
  return async (path, method, body = {}) => {
    const url = new URL(path, 'https://demo.invalid')
    const [, section, organizationId, resource, recordId, action, relatedId, relatedAction] =
      url.pathname.replace(/^\/demo(?=\/)/, '').split('/')
    if (section !== 'organizations') throw new Error('Page not found in the demo')
    if (!organizationId) {
      if (method === 'GET') return { items: structuredClone(businesses.map(({ organization }) => organization).sort(byName)) }
      const name = (body as { name: string }).name.trim()
      if (!name) throw new Error('Enter a business name')
      const organization = { id: (businesses.at(-1)?.organization.id ?? 0) + 1, name, role: 'admin' as const }
      businesses.push(emptyBusiness(organization))
      return { ...organization }
    }
    const business = businesses.find(({ organization }) => organization.id === Number(organizationId))
    if (!business) throw new Error('Business not found')
    const result = route(business, resource, {
      method, body, id: recordId === undefined ? undefined : Number(recordId),
      action, relatedId: relatedId === undefined ? undefined : Number(relatedId), relatedAction, query: url.searchParams,
    })
    return structuredClone(result)
  }
}
