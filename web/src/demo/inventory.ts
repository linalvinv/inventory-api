import type { Movement, Product } from '../models'
import { byName, findRecord, matchesArchive, matchesSearch, nextId, page } from './data'
import type { DemoBusiness, DemoMovement } from './data'

type ProductInput = Pick<Product, 'sku' | 'name' | 'description' | 'category_id' | 'price_cents' | 'cost_cents' | 'low_stock_threshold'>
type MovementInput = Pick<Movement, 'kind' | 'quantity_delta' | 'note'>
const maxQuantity = 2_147_483_647

export function saveCategory(business: DemoBusiness, name: string, id?: number) {
  name = name.trim()
  if (!name) throw new Error('Enter a category name')
  if (business.categories.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('A category with this name already exists')
  }
  if (id === undefined) {
    const category = { id: nextId(business.categories), name }
    business.categories.push(category)
    return category
  }
  const category = findRecord(business.categories, id, 'Category not found')
  category.name = name
  for (const product of business.products) {
    if (product.category_id === id) product.category_name = name
  }
  return category
}

const productSort = new Map<string, (a: Product, b: Product) => number>([
  ['sku', (a, b) => a.sku.localeCompare(b.sku)],
  ['stock', (a, b) => a.quantity - b.quantity || a.id - b.id],
  ['price', (a, b) => a.price_cents - b.price_cents || a.id - b.id],
  ['newest', (a, b) => b.id - a.id],
])

export function listProducts(business: DemoBusiness, query: URLSearchParams) {
  const category = query.get('category')
  const stock = query.get('stock')
  const products = business.products.filter((item) => matchesArchive(item, query)
    && matchesSearch(query, item.name, item.sku)
    && (!category || item.category_id === Number(category))
    && (stock !== 'out' || item.quantity === 0)
    && (stock !== 'low' || item.quantity <= item.low_stock_threshold))
  products.sort(productSort.get(query.get('sort') ?? '') ?? byName)
  return page(products, query)
}

export function saveProduct(business: DemoBusiness, input: ProductInput, id?: number) {
  const sku = input.sku.trim().toUpperCase()
  const name = input.name.trim()
  if (!name || !/^[A-Z0-9._-]{1,40}$/.test(sku)) throw new Error('Enter a product name and valid SKU')
  if (business.products.some((item) => item.id !== id && item.sku === sku)) throw new Error('This SKU already exists')
  if ([input.price_cents, input.cost_cents].some((amount) => !Number.isInteger(amount) || amount < 0 || amount > 100_000_000)) {
    throw new Error('Enter a price and cost between $0 and $1,000,000')
  }
  if (!Number.isInteger(input.low_stock_threshold) || input.low_stock_threshold < 0 || input.low_stock_threshold > maxQuantity) {
    throw new Error('Enter a valid low-stock threshold')
  }
  const categoryName = input.category_id === null ? null
    : findRecord(business.categories, input.category_id, 'Category not found').name
  const fields = { ...input, sku, name, category_name: categoryName }
  if (id === undefined) {
    const product: Product = { ...fields, id: nextId(business.products), quantity: 0, archived_at: null }
    business.products.push(product)
    return product
  }
  const product = findRecord(business.products, id, 'Product not found')
  if (product.archived_at) throw new Error('Only active products can be edited')
  return Object.assign(product, fields)
}

export function recordMovement(
  business: DemoBusiness, product: Product, input: MovementInput,
  invoiceId: number | null = null, at = new Date().toISOString(),
) {
  const delta = input.quantity_delta
  const quantity = product.quantity + delta
  const note = input.note.trim()
  if (product.archived_at && input.kind !== 'adjustment') throw new Error('Use a stock adjustment for an archived product')
  if (!Number.isInteger(delta) || !delta || (input.kind === 'receipt' ? delta < 0
    : (input.kind === 'issue' || input.kind === 'sale') && delta > 0)) throw new Error('Enter a valid change in stock')
  if (quantity < 0) throw new Error('Insufficient stock for this operation')
  if (quantity > maxQuantity) throw new Error('The resulting quantity is too large')
  if (!note) throw new Error('Enter a reason or reference')
  product.quantity = quantity
  const movement: DemoMovement = {
    ...input, note, id: nextId(business.movements), product_id: product.id,
    quantity_after: quantity, invoice_id: invoiceId, created_at: at,
  }
  business.movements.push(movement)
  return movement
}
