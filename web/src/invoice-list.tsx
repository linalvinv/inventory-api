import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { message, query, useResource } from './api'
import type { ClientLocation, InvoiceSummary, Page } from './models'
import { Feedback, Field, hundredths, InvoiceTable, money, Pagination, Panel } from './ui'

type InvoicePage = Page<InvoiceSummary> & { purchases?: number; spending_cents?: string }
type PriceRange = { min_total_cents?: number; max_total_cents?: number }

export function InvoiceList({ title, extra, clientId, locations, limit = 20, searchable = false }: {
  title?: string
  extra?: ReactNode
  clientId?: number
  locations?: ClientLocation[] | undefined
  limit?: number
  searchable?: boolean
}) {
  const [filters, setFilters] = useState({ q: '', status: 'all', payment: 'all', sort: 'newest', location: '' })
  const [price, setPrice] = useState<PriceRange>({})
  const [priceError, setPriceError] = useState('')
  const [page, setPage] = useState(1)
  const endpoint = clientId === undefined ? '/invoices' : '/clients/' + clientId + '/history'
  const { location, ...criteria } = filters
  const invoices = useResource<InvoicePage>(endpoint + query({
    ...criteria, ...price, ...(location ? { location } : {}), page, limit,
  }))

  function change(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(1)
  }

  function applyPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const minimum = String(form.get('minimum') ?? '')
    const maximum = String(form.get('maximum') ?? '')
    try {
      const min = minimum ? hundredths(minimum.replace(/^\./, '0.')) : undefined
      const max = maximum ? hundredths(maximum.replace(/^\./, '0.')) : undefined
      if (min !== undefined && max !== undefined && min > max) {
        throw new Error('Maximum total must be at least the minimum.')
      }
      setPrice({ ...(min === undefined ? {} : { min_total_cents: min }), ...(max === undefined ? {} : { max_total_cents: max }) })
      setPriceError('')
      setPage(1)
    } catch (error) {
      setPriceError(message(error))
    }
  }

  return <Panel {...(title === undefined ? {} : { title })} extra={extra}>
    <div className="filters invoice-filters">
      {searchable && <Field label="Search">
        <input type="search" placeholder="Invoice number, client, or location" value={filters.q}
          onChange={(event) => change('q', event.target.value)} />
      </Field>}
      <Field label="Status"><select value={filters.status} onChange={(event) => change('status', event.target.value)}>
        <option value="all">All statuses</option><option value="draft">Draft</option>
        <option value="finalized">Finalized</option><option value="void">Void</option>
      </select></Field>
      <Field label="Payment"><select value={filters.payment} onChange={(event) => change('payment', event.target.value)}>
        <option value="all">Any payment status</option><option value="paid">Paid</option>
        <option value="unpaid">Unpaid</option>
      </select></Field>
      <Field label="Sort by"><select value={filters.sort} onChange={(event) => change('sort', event.target.value)}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        <option value="price_asc">Lowest total first</option><option value="price_desc">Highest total first</option>
      </select></Field>
      {!!locations?.length && <Field label="Location">
        <select value={location} onChange={(event) => change('location', event.target.value)}>
          <option value="">All locations</option><option value="main">Main billing details</option>
          {locations.map((item) => <option key={item.id} value={item.id}>
            {item.name}{item.archived_at ? ' (archived)' : ''}
          </option>)}
        </select>
      </Field>}
      <form className="invoice-price-filters" aria-label="Filter by invoice total" onSubmit={applyPrice} onReset={() => {
        setPrice({})
        setPage(1)
        setPriceError('')
      }}>
        <Field label="Min total (USD)"><input name="minimum" type="number" min="0" step="0.01" inputMode="decimal" /></Field>
        <Field label="Max total (USD)"><input name="maximum" type="number" min="0" step="0.01" inputMode="decimal" /></Field>
        <button type="submit" className="button secondary">Apply price</button>
        {(price.min_total_cents !== undefined || price.max_total_cents !== undefined || priceError) &&
          <button type="reset" className="button secondary">Clear price</button>}
      </form>
    </div>
    <Feedback error={priceError || invoices.error} />
    {invoices.data?.spending_cents !== undefined && <div className="summary-strip invoice-summary">
      <strong>{money(invoices.data.spending_cents)} invoiced</strong>
      <span>{invoices.data.purchases} finalized {invoices.data.purchases === 1 ? 'purchase' : 'purchases'}</span>
    </div>}
    <Feedback loading={!invoices.data && !invoices.error} />
    {invoices.data && <>
      <InvoiceTable items={invoices.data.items} />
      <Pagination page={page} total={invoices.data.total} limit={invoices.data.limit} change={setPage} />
    </>}
  </Panel>
}
