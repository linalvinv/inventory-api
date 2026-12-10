import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { query, save, useAction, useResource } from './api'
import type { Client, InvoiceSummary, Page } from './models'
import { Badge, Feedback, Field, Header, InvoiceTable, money, Pagination, Panel } from './ui'

export function ClientsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const [page, setPage] = useState(1)
  const clients = useResource<Page<Client>>('/clients' + query({ q: search, status, page }))
  return <>
    <Header title="Clients" actions={<Link className="button" to="/clients/new">Add client</Link>} />
    <Panel>
      <div className="filters">
        <Field label="Search"><input value={search} type="search" placeholder="Name or email"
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
          <td><Link className="table-link" to={'/clients/' + client.id}>{client.name}</Link>
            {client.contact_name && <small>{client.contact_name}</small>}
          </td>
          <td>{client.email || '—'}</td><td>{client.phone || '—'}</td>
          <td>{client.archived_at ? <Badge>Archived</Badge> : <Badge tone="green">Active</Badge>}</td>
        </tr>)}</tbody>
      </table></div>}
      {clients.data && <Pagination page={page} limit={clients.data.limit} total={clients.data.total} change={setPage} />}
    </Panel>
  </>
}

function ClientForm({ client, done }: { client?: Client; done: (value: Client) => void }) {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    void action.run(async () => {
      done(await save<Client>(client ? '/clients/' + client.id : '/clients', client ? 'PUT' : 'POST', data))
    })
  }

  return <form className="panel-body" onSubmit={submit}>
    <fieldset disabled={Boolean(client?.archived_at) || action.busy} className="form-grid">
      <Field label="Name"><input name="name" required maxLength={160} defaultValue={client?.name} /></Field>
      <Field label="Contact name"><input name="contact_name" maxLength={160} defaultValue={client?.contact_name} /></Field>
      <Field label="Email"><input name="email" type="email" maxLength={254} defaultValue={client?.email} /></Field>
      <Field label="Phone"><input name="phone" type="tel" maxLength={60} defaultValue={client?.phone} /></Field>
      <Field label="Billing address" wide><textarea name="billing_address" rows={3} maxLength={1000} defaultValue={client?.billing_address} /></Field>
      <Field label="Notes" wide><textarea name="notes" rows={3} maxLength={2000} defaultValue={client?.notes} /></Field>
    </fieldset>
    <Feedback error={action.error} />
    {!client?.archived_at && <div className="actions form-actions">
      <button className="button" disabled={action.busy}>{client ? 'Save changes' : 'Create client'}</button>
      {!client && <Link className="button secondary" to="/clients">Cancel</Link>}
    </div>}
  </form>
}

export function NewClient() {
  const navigate = useNavigate()
  return <>
    <Header title="Add client" actions={<Link className="button secondary" to="/clients">Back to clients</Link>} />
    <Panel title="Client details"><ClientForm done={(client) => navigate('/clients/' + client.id)} /></Panel>
  </>
}

type History = Page<InvoiceSummary> & { purchases: number; spending_cents: string }

export function ClientPage() {
  const { id = '' } = useParams()
  const [page, setPage] = useState(1)
  const client = useResource<Client>('/clients/' + id)
  const history = useResource<History>('/clients/' + id + '/history' + query({ page }))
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
      <Link className="button secondary" to="/clients">Back to clients</Link>
      {record && !record.archived_at &&
        <button className="button secondary danger" disabled={action.busy} onClick={archive}>Archive</button>}
    </>} />
    <Feedback error={client.error ?? action.error} loading={!record} />
    {record && <>
      {history.data && <div className="summary-strip">
        <strong>{money(history.data.spending_cents)} invoiced</strong>
        <span>{history.data.purchases} finalized purchases</span>
        {record.archived_at && <Badge>Archived</Badge>}
      </div>}
      <Panel title="Client details">
        <ClientForm key={JSON.stringify(record)} client={record} done={client.reload} />
      </Panel>
      <Panel title="Invoice history">
        <Feedback error={history.error} loading={!history.data} />
        {history.data && <>
          <InvoiceTable items={history.data.items.map((invoice) => ({ ...invoice, client_name: record.name }))} />
          <Pagination page={page} limit={history.data.limit} total={history.data.total} change={setPage} />
        </>}
      </Panel>
    </>}
  </>
}
