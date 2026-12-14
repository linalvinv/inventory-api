export type Page<T> = { items: T[]; total: number; page: number; limit: number }
export type Category = { id: number; name: string }
export type Product = {
  id: number
  sku: string
  name: string
  description: string
  category_id: number | null
  category_name: string | null
  price_cents: number
  cost_cents: number
  quantity: number
  low_stock_threshold: number
  archived_at: string | null
}
export type Movement = {
  id: number
  kind: 'receipt' | 'issue' | 'adjustment' | 'sale'
  quantity_delta: number
  quantity_after: number
  note: string
  created_at: string
  invoice_id: number | null
}
export type Client = {
  id: number
  name: string
  contact_name: string
  email: string
  additional_emails: string[]
  phone: string
  billing_address: string
  notes: string
  archived_at: string | null
}
export type ClientLocation = Client & { client_id: number }
export type ClientListItem = Client & { location_count: number }
export type InvoiceSummary = {
  id: number
  client_name?: string | null
  client_location_name?: string | null
  status: 'draft' | 'finalized' | 'void'
  payment_status: 'paid' | 'unpaid'
  total_cents: string
  created_at: string
  finalized_at: string | null
}
export type InvoiceLine = {
  product_id: number
  product_name: string
  product_sku: string
  quantity: number
  unit_price_cents: number
}
export type Invoice = InvoiceSummary & {
  client_id: number | null
  client_location_id: number | null
  client_snapshot: (Pick<Client, 'name' | 'contact_name' | 'email' | 'phone' | 'billing_address'> & {
    location_name?: string
    additional_emails?: string[]
  }) | null
  subtotal_cents: string
  discount_cents: string
  tax_bps: number
  tax_cents: string
  void_reason: string | null
  items: InvoiceLine[]
}
export type Report = {
  days: number
  invoices: number
  units: string
  net_sales_cents: string
  gross_profit_cents: string
  inventory_value_cents: string
  low_stock: number
  out_of_stock: number
  active_products: number
  no_recent_sales: number
  products: Array<Pick<Product, 'id' | 'sku' | 'name' | 'quantity' | 'archived_at'> & {
    units: string
    line_sales_cents: string
  }>
  categories: Array<{ category_name: string | null; units: string; line_sales_cents: string }>
  category_stock: Array<{ category_name: string | null; units: string }>
  trend: Array<{ day: string; net_sales_cents: string }>
}

export type User = { id: number; email: string }
export type Organization = { id: number; name: string; role: 'admin' | 'user' }
export type Member = User & { role: Organization['role'] }
export type ActivityEntry = {
  id: number
  action: string
  subject_type: 'invoice' | 'product' | 'client' | 'invitation' | 'member'
  subject_id: number
  detail: string
  created_at: string
}
export type Invitation = { id: number; email: string; role: Organization['role']; expires_at: string }
