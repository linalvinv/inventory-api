import type { Report } from '../models'
import { byName, dayMs } from './data'
import type { DemoBusiness } from './data'

type Sales = { units: bigint; revenue: bigint }
const zeroSales = { units: 0n, revenue: 0n }

function reportDay(isoDate: string) {
  const date = new Date(isoDate)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function addSale<T>(totals: Map<T, Sales>, key: T, units: bigint, revenue: bigint) {
  const previous = totals.get(key) ?? zeroSales
  totals.set(key, { units: previous.units + units, revenue: previous.revenue + revenue })
}

export function report(business: DemoBusiness, days: number): Report {
  const cutoff = Date.now() - days * dayMs
  const invoices = business.invoices.filter((invoice) =>
    invoice.status === 'finalized' && invoice.finalized_at && Date.parse(invoice.finalized_at) >= cutoff)
  const productSales = new Map<number, Sales>()
  const categorySales = new Map<string | null, Sales>()
  const dailySales = new Map<string, bigint>()
  let total = 0n
  let units = 0n
  let cost = 0n

  for (const invoice of invoices) {
    const net = BigInt(invoice.subtotal_cents) - BigInt(invoice.discount_cents)
    const day = reportDay(invoice.finalized_at!)
    total += net
    dailySales.set(day, (dailySales.get(day) ?? 0n) + net)
    for (const line of invoice.items) {
      const quantity = BigInt(line.quantity)
      const revenue = quantity * BigInt(line.unit_price_cents)
      units += quantity
      cost += quantity * BigInt(line.unit_cost_cents)
      addSale(productSales, line.product_id, quantity, revenue)
      addSale(categorySales, line.category_name, quantity, revenue)
    }
  }

  const active = business.products.filter((product) => !product.archived_at)
  const categoryStock = new Map<string | null, bigint>()
  for (const { category_name, quantity } of active) {
    categoryStock.set(category_name, (categoryStock.get(category_name) ?? 0n) + BigInt(quantity))
  }
  const category_stock = Array.from(categoryStock, ([category_name, stock]) => ({ category_name, units: String(stock) }))
    .sort((a, b) => Number(BigInt(b.units) - BigInt(a.units)) || (a.category_name ?? '').localeCompare(b.category_name ?? ''))
  const products = business.products.filter((product) => !product.archived_at || productSales.has(product.id))
    .map(({ id, name, sku, quantity, archived_at }) => {
      const sales = productSales.get(id) ?? zeroSales
      return { id, name, sku, quantity, archived_at, units: String(sales.units), line_sales_cents: String(sales.revenue) }
    })
    .sort((a, b) => Number(BigInt(b.units) - BigInt(a.units)) || byName(a, b)).slice(0, 100)
  const categories = Array.from(categorySales, ([category_name, sales]) =>
    ({ category_name, units: String(sales.units), line_sales_cents: String(sales.revenue) }))
    .sort((a, b) => Number(BigInt(b.line_sales_cents) - BigInt(a.line_sales_cents)))
  const trend = Array.from(dailySales, ([day, value]) => ({ day, net_sales_cents: String(value) }))
    .sort((a, b) => a.day.localeCompare(b.day))

  return {
    days, invoices: invoices.length, units: String(units), net_sales_cents: String(total),
    gross_profit_cents: String(total - cost),
    inventory_value_cents: String(business.products.reduce((value, product) =>
      value + BigInt(product.cost_cents) * BigInt(product.quantity), 0n)),
    low_stock: active.filter((product) => product.quantity <= product.low_stock_threshold).length,
    out_of_stock: active.filter((product) => product.quantity === 0).length,
    active_products: active.length,
    no_recent_sales: active.filter((product) => !productSales.has(product.id)).length,
    products, categories, category_stock, trend,
  }
}
