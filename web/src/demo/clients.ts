import type { Client, ClientLocation } from '../models'
import { byName, findRecord, matchesArchive, matchesSearch, nextId, page } from './data'
import type { DemoBusiness } from './data'

type ClientInput = Pick<Client, 'name'> & Partial<Omit<Client, 'id' | 'name' | 'archived_at'>>

function contactFields(input: ClientInput, previous?: Client) {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a contact or location name')
  const email = input.email?.trim() ?? ''
  const extra = input.additional_emails ?? previous?.additional_emails ?? []
  return {
    name,
    contact_name: input.contact_name?.trim() ?? '',
    email,
    additional_emails: [...new Set(extra.map((address) => address.trim().toLowerCase())
      .filter((address) => address && address !== email.toLowerCase()))],
    phone: input.phone?.trim() ?? '',
    billing_address: input.billing_address?.trim() ?? '',
    notes: input.notes?.trim() ?? '',
  }
}

function matchesContact(query: URLSearchParams, item: Client) {
  return matchesSearch(query, item.name, item.contact_name, item.email, ...item.additional_emails)
}

export function listClients(business: DemoBusiness, query: URLSearchParams) {
  const clients = business.clients.filter((item) => matchesArchive(item, query)
    && (matchesContact(query, item) || business.locations.some((location) =>
      location.client_id === item.id && matchesContact(query, location)))).sort(byName)
  return page(clients.map((item) => ({
    ...item, location_count: business.locations.filter((location) => location.client_id === item.id && !location.archived_at).length,
  })), query)
}

export function saveClient(business: DemoBusiness, input: ClientInput, id?: number) {
  if (id === undefined) {
    const client = { ...contactFields(input), id: nextId(business.clients), archived_at: null }
    business.clients.push(client)
    return client
  }
  const client = findRecord(business.clients, id, 'Client not found')
  if (client.archived_at) throw new Error('Only active clients can be edited')
  return Object.assign(client, contactFields(input, client))
}

export function listLocations(business: DemoBusiness, clientId: number) {
  return business.locations.filter((item) => item.client_id === clientId)
    .sort((a, b) => Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at)) || byName(a, b))
}

export function saveLocation(business: DemoBusiness, client: Client, input: ClientInput, id?: number): ClientLocation {
  if (client.archived_at) throw new Error('Active client not found')
  if (id === undefined) {
    const location = { ...contactFields(input), id: nextId(business.locations), client_id: client.id, archived_at: null }
    business.locations.push(location)
    return location
  }
  const location = findRecord(listLocations(business, client.id), id, 'Location not found')
  if (location.archived_at) throw new Error('Only active locations can be edited')
  return Object.assign(location, contactFields(input, location))
}
