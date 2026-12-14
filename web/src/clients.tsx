import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { InvoiceList } from './invoice-list'
import { query, useSave, useAction, useResource } from './api'
import type { Client, ClientListItem, ClientLocation, Page } from './models'
import { WorkspaceLink, useWorkspaceNavigate, Badge, Feedback, Field, Header, Pagination, Panel } from './ui'

export function ClientsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const [page, setPage] = useState(1)
  const clients = useResource<Page<ClientListItem>>('/clients' + query({ q: search, status, page }))
  return <>
    <Header title="Clients" actions={<WorkspaceLink className="button" to="/clients/new">Add client</WorkspaceLink>} />
    <Panel>
      <div className="filters">
        <Field label="Search"><input value={search} type="search" placeholder="Name, location, or email"
          onChange={(event) => { setSearch(event.target.value); setPage(1) }} /></Field>
        <Field label="Status"><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
          <option value="active">Active</option><option value="archived">Archived</option><option value="all">All clients</option>
        </select></Field>
      </div>
      <Feedback error={clients.error} loading={!clients.data} />
      {clients.data?.items.length === 0 && <Feedback empty="No clients match these filters." />}
      {!!clients.data?.items.length && <div className="table-wrap"><table>
        <thead><tr><th>Client</th><th>Email</th><th>Phone</th><th>Status</th></tr></thead>
        <tbody>{clients.data.items.map((client) => <tr key={client.id}>
          <td><WorkspaceLink className="table-link" to={'/clients/' + client.id}>{client.name}</WorkspaceLink>
            {client.contact_name && <small>{client.contact_name}</small>}
            {client.location_count > 0 && <small>{client.location_count} {client.location_count === 1 ? 'location' : 'locations'}</small>}
          </td>
          <td>{client.email || '—'}</td><td>{client.phone || '—'}</td>
          <td>{client.archived_at ? <Badge>Archived</Badge> : <Badge tone="green">Active</Badge>}</td>
        </tr>)}</tbody>
      </table></div>}
      {clients.data && <Pagination page={page} limit={clients.data.limit} total={clients.data.total} change={setPage} />}
    </Panel>
  </>
}

function ContactForm({ target, record, location = false, readOnly, done, cancel }: {
  target: string
  record?: Client | undefined
  location?: boolean
  readOnly?: boolean
  done: (value: Client) => void
  cancel?: ReactNode
}) {
  const save = useSave()
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    const extra = String(data.additional_emails ?? '').split(',').map((address) => address.trim()).filter(Boolean)
    void action.run(async () => {
      done(await save<Client>(target, record ? 'PUT' : 'POST', { ...data, additional_emails: extra }))
    })
  }

  return <form className="panel-body" onSubmit={submit}>
    <fieldset disabled={readOnly || action.busy} className="form-grid">
      <Field label={location ? 'Location name' : 'Name'}><input name="name" required maxLength={160} defaultValue={record?.name} /></Field>
      <Field label="Contact name"><input name="contact_name" maxLength={160} defaultValue={record?.contact_name} /></Field>
      <Field label="Primary email"><input name="email" type="email" maxLength={254} defaultValue={record?.email} /></Field>
      <Field label="Additional emails"><input name="additional_emails" type="email" multiple placeholder="Separate addresses with commas"
        defaultValue={record?.additional_emails?.join(', ')} /></Field>
      <Field label="Phone"><input name="phone" type="tel" maxLength={60} defaultValue={record?.phone} /></Field>
      <Field label="Billing address" wide><textarea name="billing_address" rows={3} maxLength={1000} defaultValue={record?.billing_address} /></Field>
      <Field label="Notes" wide><textarea name="notes" rows={3} maxLength={2000} defaultValue={record?.notes} /></Field>
    </fieldset>
    <Feedback error={action.error} />
    {!readOnly && <div className="actions form-actions">
      <button className="button" disabled={action.busy}>{record ? 'Save changes' : location ? 'Create location' : 'Create client'}</button>
      {cancel}
    </div>}
  </form>
}

export function NewClient() {
  const navigate = useWorkspaceNavigate()
  return <>
    <Header title="Add client" actions={<WorkspaceLink className="button secondary" to="/clients">Back to clients</WorkspaceLink>} />
    <Panel title="Client details">
      <ContactForm target="/clients" done={(client) => navigate('/clients/' + client.id)}
        cancel={<WorkspaceLink className="button secondary" to="/clients">Cancel</WorkspaceLink>} />
    </Panel>
  </>
}

type LocationResource = ReturnType<typeof useResource<{ items: ClientLocation[] }>>

function Locations({ client, locations }: { client: Client; locations: LocationResource }) {
  const target = '/clients/' + client.id + '/locations'
  const save = useSave()
  const action = useAction()
  const [editor, setEditor] = useState<number | 'new' | null>(null)
  const location = locations.data?.items.find((item) => item.id === editor)
  const editing = !client.archived_at && (editor === 'new' || location)
  const close = () => setEditor(null)

  function archive(item: ClientLocation) {
    if (!window.confirm('Archive ' + item.name + '?')) return
    void action.run(async () => {
      await save(target + '/' + item.id + '/archive', 'POST')
      if (editor === item.id) close()
      locations.reload()
    })
  }

  return <Panel title="Locations" extra={!client.archived_at && (
    <button type="button" className="button secondary" onClick={() => setEditor('new')}>Add location</button>
  )}>
    <Feedback error={locations.error ?? action.error} loading={!locations.data} />
    {editing && <ContactForm key={editor} location target={location ? target + '/' + location.id : target}
      record={location} done={() => { close(); locations.reload() }}
      cancel={<button type="button" className="button secondary" onClick={close}>Cancel</button>} />}
    {!editing && locations.data?.items.length === 0 && <Feedback empty="No locations added. Invoices use this client’s main billing details." />}
    {!!locations.data?.items.length && <ul className="client-locations">
      {locations.data.items.map((item) => {
        const emails = [item.email, ...item.additional_emails].filter(Boolean)
        return <li key={item.id} className="client-location">
          <div className="actions"><h3>{item.name}</h3>{item.archived_at && <Badge>Archived</Badge>}</div>
          {item.contact_name && <p>{item.contact_name}</p>}
          {!!emails.length && <p>{emails.join(', ')}</p>}
          {item.phone && <p>{item.phone}</p>}
          {item.billing_address && <p className="address">{item.billing_address}</p>}
          {item.notes && <p className="muted">{item.notes}</p>}
          {!client.archived_at && !item.archived_at && <div className="actions form-actions">
            <button type="button" className="button secondary" aria-label={'Edit location ' + item.name}
              onClick={() => setEditor(item.id)}>Edit</button>
            <button type="button" className="button secondary danger" aria-label={'Archive location ' + item.name}
              disabled={action.busy} onClick={() => archive(item)}>Archive</button>
          </div>}
        </li>
      })}
    </ul>}
  </Panel>
}

export function ClientPage() {
  const save = useSave()
  const { id = '' } = useParams()
  const client = useResource<Client>('/clients/' + id)
  const locations = useResource<{ items: ClientLocation[] }>('/clients/' + id + '/locations')
  const action = useAction()
  const record = client.data

  function archive() {
    if (!record || !window.confirm('Archive ' + record.name + '?')) return
    void action.run(async () => {
      await save('/clients/' + record.id + '/archive', 'POST')
      client.reload()
    })
  }

  return <>
    <Header title={record?.name ?? 'Client'} actions={<>
      <WorkspaceLink className="button secondary" to="/clients">Back to clients</WorkspaceLink>
      {record && !record.archived_at &&
        <button className="button secondary danger" disabled={action.busy} onClick={archive}>Archive</button>}
    </>} />
    <Feedback error={client.error ?? action.error} loading={!record} />
    {record && <>
      {record.archived_at && <div className="summary-strip"><Badge>Archived</Badge></div>}
      <Locations key={record.id} client={record} locations={locations} />
      <Panel title="Main client details">
        <ContactForm key={JSON.stringify(record)} target={'/clients/' + record.id} record={record}
          readOnly={Boolean(record.archived_at)} done={client.reload} />
      </Panel>
      <InvoiceList key={record.id} title="Invoice history" clientId={record.id} locations={locations.data?.items} />
    </>}
  </>
}
