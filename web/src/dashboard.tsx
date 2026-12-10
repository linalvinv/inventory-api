import { useState } from 'react'
import { Link } from 'react-router-dom'
import { query, useResource } from './api'
import { ProductTable } from './inventory'
import type { InvoiceSummary, Page, Product, Report } from './models'
import { date, Feedback, Field, Header, InvoiceTable, money, Panel, quantity } from './ui'

function Metric({ label, value }: { label: string; value: string | number }) {
  return <section className="metric"><h2>{label}</h2><p>{value}</p></section>
}

export function Dashboard() {
  const report = useResource<Report>('/analytics?days=30')
  const stock = useResource<Page<Product>>('/products?stock=low&sort=stock&limit=6')
  const invoices = useResource<Page<InvoiceSummary>>('/invoices?limit=6')

  return <>
    <Header title="Overview" actions={
      <Link className="button" to="/invoices/new">New invoice</Link>
    } />
    <Feedback error={report.error} loading={!report.data} />
    {report.data && <div className="metrics">
      <Metric label="Net sales · last 30 days" value={money(report.data.net_sales_cents)} />
      <Metric label="Inventory value" value={money(report.data.inventory_value_cents)} />
      <Metric label="Low-stock products" value={report.data.low_stock} />
      <Metric label="Out-of-stock products" value={report.data.out_of_stock} />
    </div>}
    <Panel title="Low stock" extra={<Link className="text-link" to="/inventory">View inventory</Link>}>
      <Feedback error={stock.error} loading={!stock.data} />
      {stock.data && (stock.data.items.length
        ? <ProductTable products={stock.data.items} />
        : <Feedback empty="No active products are at or below their low-stock threshold." />)}
    </Panel>
    <Panel title="Recent invoices" extra={<Link className="text-link" to="/invoices">View invoices</Link>}>
      <Feedback error={invoices.error} loading={!invoices.data} />
      {invoices.data && <InvoiceTable items={invoices.data.items} />}
    </Panel>
  </>
}

function SalesTrend({ trend }: { trend: Report['trend'] }) {
  if (!trend.length) return <Feedback empty="No finalized sales in this period." />
  const maximum = Math.max(1, ...trend.map((entry) => Number(entry.net_sales_cents)))
  return <ul className="sales-trend">
    {trend.map((entry) => <li key={entry.day}>
      <span>{date(entry.day)}</span>
      <div className="bar-track" aria-hidden="true">
        <div className="bar-fill" style={{ width: (Number(entry.net_sales_cents) / maximum * 100) + '%' }} />
      </div>
      <strong>{money(entry.net_sales_cents)}</strong>
    </li>)}
  </ul>
}

export function Reports() {
  const [days, setDays] = useState('30')
  const report = useResource<Report>('/analytics' + query({ days }))
  const data = report.data

  return <>
    <Header title="Sales reports" actions={
      <Field label="Reporting period"><select value={days} onChange={(event) => setDays(event.target.value)}>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
      </select></Field>
    } />
    <Feedback error={report.error} loading={!data} />
    {data && <>
      <div className="metrics">
        <Metric label="Net sales before tax" value={money(data.net_sales_cents)} />
        <Metric label="Estimated gross profit" value={money(data.gross_profit_cents)} />
        <Metric label="Units sold" value={quantity(data.units)} />
        <Metric label="Active products with no sales" value={data.no_recent_sales} />
      </div>
      <Panel title="Daily net sales before tax"><SalesTrend trend={data.trend} /></Panel>
      <Panel title="Top product sales before discounts and tax">
        {!data.products.length ? <Feedback empty="No products to report." /> : <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th className="number">Units sold</th><th className="number">On hand</th><th className="number">Sales</th></tr></thead>
          <tbody>{data.products.map((product) => <tr key={product.id}>
            <td><Link className="table-link" to={'/inventory/' + product.id}>{product.name}</Link><small>{product.sku}</small></td>
            <td className="number">{quantity(product.units)}</td><td className="number">{quantity(product.quantity)}</td>
            <td className="number">{money(product.line_sales_cents)}</td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
      <Panel title="Category sales before discounts and tax">
        {!data.categories.length ? <Feedback empty="No category sales in this period." /> : <div className="table-wrap"><table>
          <thead><tr><th>Category at time of sale</th><th className="number">Units sold</th><th className="number">Sales</th></tr></thead>
          <tbody>{data.categories.map((category) => <tr key={category.category_name ?? ''}>
            <td>{category.category_name ?? 'Uncategorized'}</td><td className="number">{quantity(category.units)}</td>
            <td className="number">{money(category.line_sales_cents)}</td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
    </>}
  </>
}
