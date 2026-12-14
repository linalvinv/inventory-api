import { useState } from 'react'
import { query, useResource } from './api'
import { ProductTable } from './inventory'
import { InvoiceList } from './invoice-list'
import type { Page, Product, Report } from './models'
import { WorkspaceLink, date, Feedback, Field, Header, money, Panel, quantity } from './ui'

function Metric({ label, value }: { label: string; value: string | number }) {
  return <section className="metric"><h2>{label}</h2><p>{value}</p></section>
}

export function Dashboard() {
  const report = useResource<Report>('/analytics?days=30')
  const stock = useResource<Page<Product>>('/products?stock=low&sort=stock&limit=6')

  return <>
    <Header title="Overview" actions={
      <WorkspaceLink className="button" to="/invoices/new">New invoice</WorkspaceLink>
    } />
    <Feedback error={report.error} loading={!report.data} />
    {report.data && <div className="metrics">
      <Metric label="Net sales · last 30 days" value={money(report.data.net_sales_cents)} />
      <Metric label="Inventory value" value={money(report.data.inventory_value_cents)} />
      <Metric label="Low-stock products" value={report.data.low_stock} />
      <Metric label="Out-of-stock products" value={report.data.out_of_stock} />
    </div>}
    <Panel title="Low stock" extra={<WorkspaceLink className="text-link" to="/inventory">View inventory</WorkspaceLink>}>
      <Feedback error={stock.error} loading={!stock.data} />
      {stock.data && (stock.data.items.length
        ? <ProductTable products={stock.data.items} />
        : <Feedback empty="No active products are at or below their low-stock threshold." />)}
    </Panel>
    <InvoiceList title="Invoices" limit={6} extra={<WorkspaceLink className="text-link" to="/invoices">View invoices</WorkspaceLink>} />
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

const categoryPalette = ['#196448', '#377aa8', '#a74e30', '#75549d', '#ae841c', '#2a8583', '#9c4670', '#596a31']
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })

function CategoryPie({ values, colors, format, empty }: {
  values: Array<{ category_name: string | null; value: string }>
  colors: Map<string | null, string>
  format: (value: string) => string
  empty: string
}) {
  const amounts = values.map(({ category_name, value }) => ({ category_name, value, amount: BigInt(value) }))
    .filter(({ amount }) => amount > 0n)
  const total = amounts.reduce((sum, { amount }) => sum + amount, 0n)
  if (total === 0n) return <Feedback empty={empty} />

  let cumulative = 0n
  const slices = amounts.map(({ category_name, value, amount }) => {
    const start = Number(cumulative) / Number(total)
    cumulative += amount
    return {
      category_name, value, start, end: Number(cumulative) / Number(total),
      share: Number(amount) / Number(total), color: colors.get(category_name)!,
    }
  })
  const fill = slices.map(({ color, start, end }) => `${color} ${start}turn ${end}turn`).join(', ')

  return <div className="category-pie">
    <div className="pie-graphic" aria-hidden="true" style={{ backgroundImage: `conic-gradient(${fill})` }} />
    <ul className="pie-legend">
      {slices.map(({ category_name, value, share, color }) => <li key={category_name === null ? 'none' : 'name:' + category_name}>
        <span className="pie-swatch" aria-hidden="true" style={{ backgroundColor: color }} />
        <div>
          <span className="pie-category">{category_name ?? 'Uncategorized'}</span>
          <div className="pie-values"><strong>{format(value)}</strong><span>{share < 0.001 ? '<0.1%' : percent.format(share)}</span></div>
        </div>
      </li>)}
    </ul>
  </div>
}

function CategoryCharts({ sales, stock }: { sales: Report['categories']; stock: Report['category_stock'] }) {
  const names = [...new Set([...sales, ...stock].map(({ category_name }) => category_name))]
    .sort((a, b) => (a ?? '').localeCompare(b ?? ''))
  const colors = new Map(names.map((name, index) =>
    [name, categoryPalette[index] ?? `hsl(${(index * 137.5) % 360} 55% 42%)`]))
  return <div className="category-charts">
    <Panel title="Category sales">
      <p className="chart-caption">Sales before discounts and tax</p>
      <CategoryPie values={sales.map(({ category_name, line_sales_cents }) => ({ category_name, value: line_sales_cents }))}
        colors={colors} format={money} empty="No category sales revenue in this period." />
    </Panel>
    <Panel title="Stock by category">
      <p className="chart-caption">Current units on hand for active products</p>
      <CategoryPie values={stock.map(({ category_name, units }) => ({ category_name, value: units }))}
        colors={colors} format={quantity} empty="No active stock on hand." />
    </Panel>
  </div>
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
      <CategoryCharts sales={data.categories} stock={data.category_stock} />
      <Panel title="Daily net sales before tax"><SalesTrend trend={data.trend} /></Panel>
      <Panel title="Top product sales before discounts and tax">
        {!data.products.length ? <Feedback empty="No products to report." /> : <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th className="number">Units sold</th><th className="number">On hand</th><th className="number">Sales</th></tr></thead>
          <tbody>{data.products.map((product) => <tr key={product.id}>
            <td><WorkspaceLink className="table-link" to={'/inventory/' + product.id}>{product.name}</WorkspaceLink><small>{product.sku}</small></td>
            <td className="number">{quantity(product.units)}</td><td className="number">{quantity(product.quantity)}</td>
            <td className="number">{money(product.line_sales_cents)}</td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
      {!!data.categories.length && <Panel title="Category sales before discounts and tax">
        <div className="table-wrap"><table>
          <thead><tr><th>Category at time of sale</th><th className="number">Units sold</th><th className="number">Sales</th></tr></thead>
          <tbody>{data.categories.map((category) => <tr key={category.category_name ?? ''}>
            <td>{category.category_name ?? 'Uncategorized'}</td><td className="number">{quantity(category.units)}</td>
            <td className="number">{money(category.line_sales_cents)}</td>
          </tr>)}</tbody>
        </table></div>
      </Panel>}
    </>}
  </>
}
