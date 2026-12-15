import type { ActivityEntry, Category, Client, ClientLocation, Invitation, Invoice, InvoiceLine, Member, Movement, Organization, Page, Product } from '../models'

export type DemoLine = InvoiceLine & { unit_cost_cents: number; category_name: string | null }
export type DemoInvoice = Omit<Invoice, 'items'> & { items: DemoLine[] }
export type DemoMovement = Movement & { product_id: number }

export type DemoBusiness = {
  organization: Organization
  categories: Category[]
  products: Product[]
  movements: DemoMovement[]
  clients: Client[]
  locations: ClientLocation[]
  invoices: DemoInvoice[]
  members: Member[]
  invitations: Invitation[]
  activity: Array<ActivityEntry & { actorId: number }>
  nextInvitationId: number
}

export const demoUser = { id: 1, email: 'operator@example.test' }
export const demoOverviewPath = '/demo/organizations/1'
export const dayMs = 86_400_000

export function emptyBusiness(organization: Organization): DemoBusiness {
  return {
    organization, categories: [], products: [], movements: [], clients: [], locations: [], invoices: [],
    members: [{ ...demoUser, role: organization.role }], invitations: [], activity: [], nextInvitationId: 1,
  }
}

export function addActivity(
  business: DemoBusiness,
  action: string,
  subject_type: ActivityEntry['subject_type'],
  subject_id: number,
  detail: string,
  actorId = demoUser.id,
  created_at = new Date().toISOString(),
) {
  business.activity.push({ id: nextId(business.activity), actorId, action, subject_type, subject_id, detail, created_at })
}

export function findRecord<T extends { id: number }>(items: T[], id: number, missing: string) {
  const result = items.find((item) => item.id === id)
  if (!result) throw new Error(missing)
  return result
}

export function nextId(items: ReadonlyArray<{ id: number }>) {
  return (items.at(-1)?.id ?? 0) + 1
}

export function page<T>(items: T[], query: URLSearchParams): Page<T> {
  const current = Math.max(1, Number(query.get('page')) || 1)
  const limit = Math.max(1, Number(query.get('limit')) || 20)
  return { items: items.slice((current - 1) * limit, current * limit), total: items.length, page: current, limit }
}

export function matchesArchive(record: { archived_at: string | null }, query: URLSearchParams) {
  const filter = query.get('status') ?? 'active'
  return filter === 'all' || (filter === 'archived' ? record.archived_at !== null : record.archived_at === null)
}

export function matchesSearch(query: URLSearchParams, ...texts: string[]) {
  const term = query.get('q')?.trim().toLowerCase() ?? ''
  return texts.some((text) => text.toLowerCase().includes(term))
}

export function byName(a: { name: string; id: number }, b: { name: string; id: number }) {
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id - b.id
}
