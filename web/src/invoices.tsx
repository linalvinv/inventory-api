import { useContext, useState } from 'react'
import type { FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { InvoiceList } from './invoice-list'
import { query, useSave, useAction, useResource, WorkspaceScope } from './api'
import type { Client, ClientLocation, Invoice, Page, Product } from './models'
import { WorkspaceLink, useWorkspaceNavigate, Badge, date, decimal, Feedback, Field, Header, hundredths, InvoiceBadge, money, Panel } from './ui'

export function InvoicesPage() {
  return <>
    <Header title="Invoices" actions={<WorkspaceLink className="button" to="/invoices/new">New invoice</WorkspaceLink>} />
    <InvoiceList searchable />
  </>
}

type ClientChoice = Pick<Client, 'id' | 'name'>
type DraftLine = { id: number; sku: string; name: string; units: string; price: string }

function ClientPicker({ selected, choose }: { selected: ClientChoice | null; choose: (client: ClientChoice | null) => void }) {
  const save = useSave()
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const clients = useResource<Page<Client>>('/clients' + query({ q: search, limit: 30 }))
  const action = useAction()
  const options = clients.data?.items ?? []

  function createClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    void action.run(async () => {
      const created = await save<Client>('/clients', 'POST', fields)
      choose(created)
      setAdding(false)
      clients.reload()
    })
  }

  return <Panel title="Client" extra={<button className="button secondary" type="button" onClick={() => setAdding(!adding)}>
    {adding ? 'Cancel new client' : 'Add client'}
  </button>}>
    <div className="panel-body">
      <div className="form-grid">
        <Field label="Search clients"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Name, location, or email" /></Field>
        <Field label="Invoice client"><select value={selected?.id ?? ''} onChange={(event) => {
          const id = Number(event.target.value)
          choose(options.find((item) => item.id === id) ?? (selected?.id === id ? selected : null))
        }}>
          <option value="">Walk-in</option>
          {selected && !options.some((item) => item.id === selected.id) &&
            <option value={selected.id}>{selected.name}</option>}
          {options.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
      </div>
      <Feedback error={clients.error} />
      {adding && <form className="inline-create" onSubmit={createClient}>
        <div className="form-grid">
          <Field label="New client name"><input name="name" required maxLength={160} /></Field>
          <Field label="New client email"><input name="email" type="email" maxLength={254} /></Field>
        </div>
        <Feedback error={action.error} />
        <button className="button secondary" disabled={action.busy}>Create and select client</button>
      </form>}
    </div>
  </Panel>
}

function LocationPicker({ clientId, selected, choose }: {
  clientId: number
  selected: number | null
  choose: (id: number | null) => void
}) {
  const locations = useResource<{ items: ClientLocation[] }>('/clients/' + clientId + '/locations')
  if (!locations.data) return <Feedback error={locations.error} loading />
  const active = locations.data.items.filter((item) => !item.archived_at)
  if (!active.length && selected === null) return null
  const location = locations.data.items.find((item) => item.id === selected)
  return <Panel title="Billing location">
    <div className="panel-body form-grid">
      <Field label="Location"><select value={selected ?? ''} onChange={(event) => choose(Number(event.target.value) || null)}>
        <option value="">Main billing details</option>
        {selected !== null && !active.some((item) => item.id === selected) &&
          <option value={selected} disabled>{location?.name ?? 'Location'} (unavailable)</option>}
        {active.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      {location && <div className="invoice-location-preview">
        {location.billing_address && <p className="address">{location.billing_address}</p>}
        {location.email && <p>{location.email}</p>}
      </div>}
    </div>
  </Panel>
}

function DraftEditor({ invoice }: { invoice?: Invoice }) {
  const save = useSave()
  const navigate = useWorkspaceNavigate()
  const [client, setClient] = useState<ClientChoice | null>(
    invoice?.client_id ? { id: invoice.client_id, name: invoice.client_name ?? 'Selected client' } : null,
  )
  const [locationId, setLocationId] = useState(invoice?.client_location_id ?? null)
  const [lines, setLines] = useState<DraftLine[]>(() => invoice?.items.map((item) => ({
    id: item.product_id,
    sku: item.product_sku,
    name: item.product_name,
    units: String(item.quantity),
    price: decimal(item.unit_price_cents),
  })) ?? [])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState('')
  const products = useResource<Page<Product>>('/products' + query({ q: search, limit: 30 }))
  const action = useAction()

  function addLine() {
    const product = products.data?.items.find((item) => String(item.id) === selected)
    if (!product || lines.some((line) => line.id === product.id)) return
    setLines((current) => [...current, {
      id: product.id, sku: product.sku, name: product.name, units: '1', price: decimal(product.price_cents),
    }])
    setSelected('')
  }

  function changeLine(id: number, key: 'units' | 'price', value: string) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, [key]: value } : line))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void action.run(async () => {
      const result = await save<Invoice>(invoice ? '/invoices/' + invoice.id : '/invoices', invoice ? 'PUT' : 'POST', {
        client_id: client?.id ?? null,
        client_location_id: client ? locationId : null,
        discount_cents: hundredths(String(fields.get('discount'))),
        tax_bps: hundredths(String(fields.get('tax'))),
        items: lines.map((line) => ({
          product_id: line.id,
          quantity: Number(line.units),
          unit_price_cents: hundredths(line.price),
        })),
      })
      navigate('/invoices/' + result.id)
    })
  }

  return <>
    <Header title={invoice ? 'Edit invoice #' + invoice.id : 'New invoice'} actions={
      <WorkspaceLink className="button secondary" to={invoice ? '/invoices/' + invoice.id : '/invoices'}>Cancel</WorkspaceLink>
    } />
    <ClientPicker selected={client} choose={(next) => {
      if (next?.id !== client?.id) setLocationId(null)
      setClient(next)
    }} />
    {client && <LocationPicker clientId={client.id} selected={locationId} choose={setLocationId} />}
    <Panel title="Invoice items">
      <form onSubmit={submit}>
        <div className="panel-body line-builder">
          <Field label="Search products"><input type="search" value={search} placeholder="Product name or SKU"
            onChange={(event) => { setSearch(event.target.value); setSelected('') }} /></Field>
          <Field label="Product"><select value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="">Select a product</option>
            {products.data?.items.map((product) =>
              <option key={product.id} value={product.id} disabled={lines.some((line) => line.id === product.id)}>
                {product.sku} · {product.name} ({product.quantity} on hand)
              </option>)}
          </select></Field>
          <button type="button" className="button secondary" disabled={!selected} onClick={addLine}>Add item</button>
        </div>
        <Feedback error={products.error} />
        {!lines.length && <Feedback empty="No items added." />}
        {!!lines.length && <div className="table-wrap"><table className="editable-table">
          <thead><tr><th>Product</th><th>Units</th><th>Unit price (USD)</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{lines.map((line) => <tr key={line.id}>
            <td><strong>{line.name}</strong><small>{line.sku}</small></td>
            <td><input aria-label={'Units for ' + line.sku} type="number" min="1" max="100000" required
              value={line.units} onChange={(event) => changeLine(line.id, 'units', event.target.value)} /></td>
            <td><input aria-label={'Unit price for ' + line.sku} inputMode="decimal" required
              value={line.price} onChange={(event) => changeLine(line.id, 'price', event.target.value)} /></td>
            <td><button className="button secondary" type="button"
              onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}>Remove</button></td>
          </tr>)}</tbody>
        </table></div>}
        <div className="panel-body">
          <div className="form-grid">
            <Field label="Discount (USD)"><input name="discount" inputMode="decimal" required defaultValue={decimal(invoice?.discount_cents ?? 0)} /></Field>
            <Field label="Tax rate (%)"><input name="tax" inputMode="decimal" required defaultValue={decimal(invoice?.tax_bps ?? 0)} /></Field>
          </div>
          <Feedback error={action.error} />
          <div className="actions form-actions"><button className="button" disabled={action.busy}>Save draft</button></div>
        </div>
      </form>
    </Panel>
  </>
}

export function NewInvoice() {
  return <DraftEditor />
}

export function EditInvoice() {
  const { id = '' } = useParams()
  const invoice = useResource<Invoice>('/invoices/' + id)
  if (!invoice.data) return <Feedback error={invoice.error} loading />
  if (invoice.data.status !== 'draft') return <Feedback error="Only draft invoices can be edited." />
  return <DraftEditor key={id} invoice={invoice.data} />
}

export function InvoicePage() {
  const save = useSave()
  const demo = Boolean(useContext(WorkspaceScope).transport)
  const { id = '' } = useParams()
  const invoice = useResource<Invoice>('/invoices/' + id)
  const action = useAction()
  const [showVoid, setShowVoid] = useState(false)
  const record = invoice.data
  const invoicePath = '/invoices/' + id

  function finalize() {
    if (!window.confirm('Finalize this invoice and deduct its stock?')) return
    void action.run(async () => {
      await save(invoicePath + '/finalize', 'POST')
      invoice.reload()
    })
  }

  function changePayment() {
    if (!record) return
    void action.run(async () => {
      await save(invoicePath + '/payment', 'PATCH', {
        payment_status: record.payment_status === 'paid' ? 'unpaid' : 'paid',
      })
      invoice.reload()
    })
  }

  function voidRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = new FormData(event.currentTarget).get('reason')
    void action.run(async () => {
      await save(invoicePath + '/void', 'POST', { reason })
      setShowVoid(false)
      invoice.reload()
    })
  }

  return <>
    <div className="screen-only">
      <Header title={'Invoice #' + id} actions={<>
        <WorkspaceLink className="button secondary" to="/invoices">Back to invoices</WorkspaceLink>
        {record?.status === 'draft' && <>
          <WorkspaceLink className="button secondary" to={invoicePath + '/edit'}>Edit draft</WorkspaceLink>
          <button className="button" disabled={action.busy || !record.items.length} onClick={finalize}>Finalize invoice</button>
        </>}
        {record && record.status !== 'draft' && <button className="button" onClick={() => window.print()}>Print invoice</button>}
      </>} />
      <Feedback error={invoice.error ?? action.error} loading={!record} />
    </div>
    {record && <>
      <article className="panel invoice-sheet">
        <header className="invoice-heading">
          <div>
            <p className="invoice-label">{demo ? 'Sample invoice' : 'Invoice'}</p>
            <h2>#{record.id}</h2>
            <div className="actions"><InvoiceBadge status={record.status} />
              <Badge tone={record.payment_status === 'paid' ? 'green' : 'amber'}>
                {record.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
              </Badge>
            </div>
          </div>
          <dl>
            <dt>{record.finalized_at ? 'Issued' : 'Created'}</dt>
            <dd>{date(record.finalized_at ?? record.created_at)}</dd>
            <dt>Bill to</dt><dd>{record.client_name ?? 'Walk-in'}</dd>
            {record.client_location_name && <dd>{record.client_location_name}</dd>}
            {record.client_snapshot?.contact_name && <dd>{record.client_snapshot.contact_name}</dd>}
            {record.client_snapshot?.email && <dd>{record.client_snapshot.email}</dd>}
            {record.client_snapshot?.billing_address && <dd className="address">{record.client_snapshot.billing_address}</dd>}
          </dl>
        </header>
        {record.void_reason && <p className="invoice-note"><strong>Void reason:</strong> {record.void_reason}</p>}
        {!record.items.length && <Feedback empty="No items on this draft." />}
        {!!record.items.length && <div className="table-wrap"><table>
          <thead><tr><th>Item</th><th className="number">Units</th><th className="number">Unit price</th><th className="number">Amount</th></tr></thead>
          <tbody>{record.items.map((item) => <tr key={item.product_id}>
            <td><strong>{item.product_name}</strong><small>{item.product_sku}</small></td>
            <td className="number">{item.quantity}</td><td className="number">{money(item.unit_price_cents)}</td>
            <td className="number">{money(item.quantity * item.unit_price_cents)}</td>
          </tr>)}</tbody>
        </table></div>}
        <dl className="invoice-totals">
          <div><dt>Subtotal</dt><dd>{money(record.subtotal_cents)}</dd></div>
          <div><dt>Discount</dt><dd>{money(record.discount_cents)}</dd></div>
          <div><dt>Tax ({decimal(record.tax_bps)}%)</dt><dd>{money(record.tax_cents)}</dd></div>
          <div className="grand-total"><dt>Total (USD)</dt><dd>{money(record.total_cents)}</dd></div>
        </dl>
      </article>
      <div className="actions screen-only">
        {record.status !== 'void' && <button className="button secondary" onClick={changePayment} disabled={action.busy}>
          Mark {record.payment_status === 'paid' ? 'unpaid' : 'paid'}
        </button>}
        {record.status === 'finalized' && <button className="button secondary danger" onClick={() => setShowVoid(!showVoid)}>
          {showVoid ? 'Cancel void' : 'Void invoice'}
        </button>}
      </div>
      {showVoid && <div className="screen-only"><Panel title="Void invoice">
        <form className="panel-body" onSubmit={voidRecord}>
          <Field label="Reason"><input name="reason" required maxLength={500} /></Field>
          <p className="muted">Record physically returned items through a stock adjustment.</p>
          <button className="button danger-button" disabled={action.busy}>Confirm void</button>
        </form>
      </Panel></div>}
    </>}
  </>
}
