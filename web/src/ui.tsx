import { cloneElement, useContext, useId } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { LinkProps } from 'react-router-dom'
import { WorkspaceScope } from './api'
import type { InvoiceSummary, Product } from './models'

export function PublicHeader({ children, home = '/' }: { children?: ReactNode; home?: string }) {
  return <header className="public-header">
    <Link className="brand" to={home}>Inventory<span aria-hidden="true">.</span></Link>
    <nav className="actions" aria-label="Account">{children}</nav>
  </header>
}

export function WorkspaceLink({ to, ...props }: Omit<LinkProps, 'to'> & { to: string }) {
  const { prefix } = useContext(WorkspaceScope)
  return <Link to={prefix + to} {...props} />
}

export function useWorkspaceNavigate() {
  const { prefix } = useContext(WorkspaceScope)
  const navigate = useNavigate()
  return (path: string) => navigate(prefix + path)
}

export function money(cents: string | number) {
  const amount = BigInt(cents)
  const absolute = amount < 0 ? -amount : amount
  return (amount < 0 ? '-$' : '$') + (absolute / 100n).toLocaleString('en-US') +
    '.' + String(absolute % 100n).padStart(2, '0')
}

export function decimal(cents: string | number) {
  const amount = BigInt(cents)
  return String(amount / 100n) + '.' + String(amount % 100n).padStart(2, '0')
}

export function hundredths(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error('Enter a number with up to two decimal places')
  const [whole = '', fraction = ''] = value.split('.')
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(result)) throw new Error('Amount is too large')
  return result
}

export function quantity(value: string | number) {
  return BigInt(value).toLocaleString('en-US')
}

export function date(value: string) {
  const parsed = new Date(value.length === 10 ? value + 'T00:00:00' : value)
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function Header({ title, description, actions }: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return <header className="page-header">
    <div>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="actions">{actions}</div>}
  </header>
}

export function Panel({ title, extra, children }: { title?: string; extra?: ReactNode; children: ReactNode }) {
  return <section className="panel">
    {(title || extra) && <header className="panel-header"><h2>{title}</h2>{extra}</header>}
    {children}
  </section>
}

export function Feedback({ error, loading, empty }: { error?: string | undefined; loading?: boolean; empty?: string }) {
  if (error) return <p className="feedback error" role="alert">{error}</p>
  if (loading) return <p className="feedback" role="status">Loading…</p>
  if (empty) return <p className="feedback">{empty}</p>
  return null
}

export function Badge({ tone = 'neutral', children }: {
  tone?: 'neutral' | 'green' | 'amber' | 'red'
  children: ReactNode
}) {
  return <span className={'badge ' + tone}>{children}</span>
}

export function StockBadge({ product }: { product: Product }) {
  if (product.archived_at) return <Badge>Archived</Badge>
  if (product.quantity === 0) return <Badge tone="red">Out of stock</Badge>
  if (product.quantity <= product.low_stock_threshold) return <Badge tone="amber">Low stock</Badge>
  return <Badge tone="green">In stock</Badge>
}

export function InvoiceBadge({ status }: { status: InvoiceSummary['status'] }) {
  if (status === 'finalized') return <Badge tone="green">Finalized</Badge>
  if (status === 'void') return <Badge tone="red">Void</Badge>
  return <Badge>Draft</Badge>
}

export function Pagination({ page, total, limit, change }: {
  page: number
  total: number
  limit: number
  change: (page: number) => void
}) {
  const last = Math.max(1, Math.ceil(total / limit))
  if (page === 1 && last === 1) return null
  return <div className="pagination">
    <span>Page {page} of {last}</span>
    <button type="button" className="button secondary" onClick={() => change(page - 1)} disabled={page <= 1}>Previous</button>
    <button type="button" className="button secondary" onClick={() => change(page + 1)} disabled={page >= last}>Next</button>
  </div>
}

export function InvoiceTable({ items }: { items: InvoiceSummary[] }) {
  if (!items.length) return <Feedback empty="No invoices to show." />
  return <div className="table-wrap"><table>
    <thead><tr><th>Invoice</th><th>Client</th><th>Status</th><th>Payment</th><th className="number">Total</th></tr></thead>
    <tbody>{items.map((item) => <tr key={item.id}>
      <td><WorkspaceLink className="table-link" to={'/invoices/' + item.id}>#{item.id}</WorkspaceLink><small>{date(item.created_at)}</small></td>
      <td>{item.client_name ?? 'Walk-in'}{item.client_location_name && <small>{item.client_location_name}</small>}</td>
      <td><InvoiceBadge status={item.status} /></td>
      <td>{item.payment_status === 'paid' ? 'Paid' : 'Unpaid'}</td>
      <td className="number">{money(item.total_cents)}</td>
    </tr>)}</tbody>
  </table></div>
}

export function Field({ label, children, wide = false }: {
  label: string
  children: ReactElement<{ id?: string }>
  wide?: boolean
}) {
  const id = useId()
  return <div className={wide ? 'field wide' : 'field'}>
    <label htmlFor={id}>{label}</label>
    {cloneElement(children, { id })}
  </div>
}
