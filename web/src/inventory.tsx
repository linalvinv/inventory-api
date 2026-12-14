import { useState } from 'react'
import type { FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { query, useSave, useAction, useResource } from './api'
import type { Category, Movement, Page, Product } from './models'
import { WorkspaceLink, useWorkspaceNavigate, date, decimal, Feedback, Field, Header, hundredths, money, Pagination, Panel, StockBadge } from './ui'

export function ProductTable({ products }: { products: Product[] }) {
  if (!products.length) return <Feedback empty="No products match these filters." />
  return <div className="table-wrap"><table>
    <thead><tr>
      <th>Product</th><th>Category</th><th className="number">Price</th><th className="number">On hand</th><th>Status</th>
    </tr></thead>
    <tbody>{products.map((product) => <tr key={product.id}>
      <td><WorkspaceLink className="table-link" to={'/inventory/' + product.id}>{product.name}</WorkspaceLink><small className="sku">{product.sku}</small></td>
      <td>{product.category_name ?? '—'}</td>
      <td className="number">{money(product.price_cents)}</td>
      <td className="number tabular">{product.quantity.toLocaleString('en-US')}</td>
      <td><StockBadge product={product} /></td>
    </tr>)}</tbody>
  </table></div>
}

function CategoryManager({ categories, reload }: { categories: Category[]; reload: () => void }) {
  const save = useSave()
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>, category?: Category) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '')
    void action.run(async () => {
      if (category) {
        await save('/categories/' + category.id, 'PUT', { name })
      } else {
        await save('/categories', 'POST', { name })
        form.reset()
      }
      reload()
    })
  }

  return <details className="panel category-manager">
    <summary>Manage categories</summary>
    <div className="panel-body">
      <Feedback error={action.error} />
      {categories.map((category) => <form className="inline-form" key={category.id + ':' + category.name}
        onSubmit={(event) => submit(event, category)}>
        <input name="name" defaultValue={category.name} aria-label={'Category ' + category.name} required maxLength={100} />
        <button className="button secondary" disabled={action.busy}>Rename</button>
      </form>)}
      <form className="inline-form" onSubmit={submit}>
        <input name="name" placeholder="New category" aria-label="New category" required maxLength={100} />
        <button className="button" disabled={action.busy}>Add category</button>
      </form>
    </div>
  </details>
}

export function InventoryPage() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('active')
  const [stock, setStock] = useState('all')
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(1)
  const categories = useResource<{ items: Category[] }>('/categories')
  const products = useResource<Page<Product>>('/products' + query({
    q: search, status, stock, sort, page, ...(category ? { category } : {}),
  }))

  function filter(change: (value: string) => void, value: string) {
    change(value)
    setPage(1)
  }

  return <>
    <Header title="Inventory" actions={<WorkspaceLink className="button" to="/inventory/new">Add product</WorkspaceLink>} />
    <Panel>
      <div className="filters">
        <Field label="Search"><input type="search" value={search} onChange={(event) => filter(setSearch, event.target.value)} placeholder="Product name or SKU" /></Field>
        <Field label="Category"><select value={category} onChange={(event) => filter(setCategory, event.target.value)}>
          <option value="">All categories</option>
          {categories.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="Stock"><select value={stock} onChange={(event) => filter(setStock, event.target.value)}>
          <option value="all">All stock</option><option value="low">Low stock</option><option value="out">Out of stock</option>
        </select></Field>
        <Field label="Status"><select value={status} onChange={(event) => filter(setStatus, event.target.value)}>
          <option value="active">Active</option><option value="archived">Archived</option><option value="all">All products</option>
        </select></Field>
        <Field label="Sort by"><select value={sort} onChange={(event) => filter(setSort, event.target.value)}>
          <option value="name">Name</option><option value="sku">SKU</option><option value="stock">Stock</option>
          <option value="price">Price</option><option value="newest">Newest</option>
        </select></Field>
      </div>
      <Feedback error={products.error ?? categories.error} loading={!products.data} />
      {products.data && <>
        <ProductTable products={products.data.items} />
        <Pagination page={page} total={products.data.total} limit={products.data.limit} change={setPage} />
      </>}
    </Panel>
    <CategoryManager categories={categories.data?.items ?? []} reload={() => { categories.reload(); products.reload() }} />
  </>
}

function ProductForm({ product, categories, done }: { product?: Product; categories: Category[]; done: (product: Product) => void }) {
  const save = useSave()
  const action = useAction()
  const archived = Boolean(product?.archived_at)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    void action.run(async () => {
      const assignment = values.get('category_id')
      const updated = await save<Product>(product ? '/products/' + product.id : '/products', product ? 'PUT' : 'POST', {
        sku: values.get('sku'),
        name: values.get('name'),
        description: values.get('description'),
        category_id: assignment ? Number(assignment) : null,
        price_cents: hundredths(String(values.get('price'))),
        cost_cents: hundredths(String(values.get('cost'))),
        low_stock_threshold: Number(values.get('low_stock_threshold')),
      })
      done(updated)
    })
  }

  return <form className="panel-body" onSubmit={submit}>
    <fieldset disabled={archived || action.busy} className="form-grid">
      <Field label="Product name"><input name="name" required maxLength={160} defaultValue={product?.name} /></Field>
      <Field label="SKU"><input name="sku" required maxLength={40} pattern="[A-Za-z0-9._\-]+" defaultValue={product?.sku} /></Field>
      <Field label="Category"><select name="category_id" defaultValue={product?.category_id ?? ''}>
        <option value="">Uncategorized</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select></Field>
      <Field label="Low-stock threshold"><input name="low_stock_threshold" type="number" min="0" required defaultValue={product?.low_stock_threshold ?? 0} /></Field>
      <Field label="Selling price (USD)"><input name="price" inputMode="decimal" required defaultValue={decimal(product?.price_cents ?? 0)} /></Field>
      <Field label="Acquisition cost (USD)"><input name="cost" inputMode="decimal" required defaultValue={decimal(product?.cost_cents ?? 0)} /></Field>
      <Field label="Description" wide><textarea name="description" rows={3} maxLength={2000} defaultValue={product?.description} /></Field>
    </fieldset>
    <Feedback error={action.error} />
    {!archived && <div className="actions form-actions">
      <button className="button" disabled={action.busy}>{product ? 'Save changes' : 'Create product'}</button>
      {!product && <WorkspaceLink className="button secondary" to="/inventory">Cancel</WorkspaceLink>}
    </div>}
  </form>
}

export function NewProduct() {
  const navigate = useWorkspaceNavigate()
  const categories = useResource<{ items: Category[] }>('/categories')
  return <>
    <Header title="Add product" actions={<WorkspaceLink className="button secondary" to="/inventory">Back to inventory</WorkspaceLink>} />
    <Panel title="Product details">
      <Feedback error={categories.error} loading={!categories.data} />
      {categories.data && <ProductForm categories={categories.data.items} done={(product) => navigate('/inventory/' + product.id)} />}
    </Panel>
  </>
}

function StockForm({ product, done }: { product: Product; done: () => void }) {
  const save = useSave()
  const archived = Boolean(product.archived_at)
  const [kind, setKind] = useState(archived ? 'adjustment' : 'receipt')
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const amount = Number(values.get('units'))
    void action.run(async () => {
      await save('/products/' + product.id + '/movements', 'POST', {
        kind, quantity_delta: kind === 'issue' ? -amount : amount, note: values.get('note'),
      })
      form.reset()
      done()
    })
  }

  return <form className="panel-body" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Movement"><select value={kind} onChange={(event) => setKind(event.target.value)}>
        {!archived && <><option value="receipt">Receive stock</option><option value="issue">Issue stock</option></>}
        <option value="adjustment">Adjustment</option>
      </select></Field>
      <Field label={kind === 'adjustment' ? 'Quantity change (+ or −)' : 'Units'}>
        <input name="units" type="number" required {...(kind === 'adjustment' ? {} : { min: 1 })} />
      </Field>
      <Field label="Reason or reference" wide><input name="note" placeholder="Delivery, count correction, or invoice number" required maxLength={500} /></Field>
    </div>
    <Feedback error={action.error} />
    <div className="actions form-actions"><button className="button" disabled={action.busy}>Record movement</button></div>
  </form>
}

export function ProductPage() {
  const save = useSave()
  const { id = '' } = useParams()
  const [page, setPage] = useState(1)
  const product = useResource<Product>('/products/' + id)
  const categories = useResource<{ items: Category[] }>('/categories')
  const movements = useResource<Page<Movement>>('/products/' + id + '/movements' + query({ page }))
  const action = useAction()
  const item = product.data

  function archive() {
    if (!item || !window.confirm('Archive ' + item.name + '?')) return
    void action.run(async () => {
      await save('/products/' + item.id + '/archive', 'POST')
      product.reload()
    })
  }

  return <>
    <Header title={item?.name ?? 'Product'} description={item?.sku ?? ''} actions={<>
      <WorkspaceLink className="button secondary" to="/inventory">Back to inventory</WorkspaceLink>
      {item && !item.archived_at && <button className="button secondary danger" disabled={action.busy} onClick={archive}>Archive</button>}
    </>} />
    <Feedback error={product.error ?? categories.error ?? action.error} loading={!item} />
    {item && <>
      <div className="summary-strip">
        <strong>{item.quantity.toLocaleString('en-US')} on hand</strong>
        <StockBadge product={item} />
      </div>
      <div className="two-columns">
        <Panel title="Product details">
          {categories.data && <ProductForm key={JSON.stringify(item)} product={item} categories={categories.data.items} done={product.reload} />}
        </Panel>
        <Panel title="Change stock">
          <StockForm key={String(item.archived_at)} product={item} done={() => { product.reload(); movements.reload(); setPage(1) }} />
        </Panel>
      </div>
      <Panel title="Stock history">
        <Feedback error={movements.error} loading={!movements.data} />
        {movements.data?.items.length === 0 && <Feedback empty="No stock movements recorded." />}
        {!!movements.data?.items.length && <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Movement</th><th>Reference</th><th className="number">Change</th><th className="number">Balance</th></tr></thead>
          <tbody>{movements.data.items.map((movement) => <tr key={movement.id}>
            <td>{date(movement.created_at)}</td><td className="capitalize">{movement.kind}</td>
            <td>{movement.invoice_id ? <WorkspaceLink to={'/invoices/' + movement.invoice_id}>{movement.note}</WorkspaceLink> : movement.note}</td>
            <td className={'number ' + (movement.quantity_delta > 0 ? 'positive' : '')}>
              {movement.quantity_delta > 0 ? '+' : ''}{movement.quantity_delta}
            </td>
            <td className="number">{movement.quantity_after}</td>
          </tr>)}</tbody>
        </table></div>}
        {movements.data && <Pagination page={page} total={movements.data.total} limit={movements.data.limit} change={setPage} />}
      </Panel>
    </>}
  </>
}
