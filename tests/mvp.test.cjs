const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const net = require('node:net')
const { once } = require('node:events')
const { test } = require('node:test')
const { Client } = require('pg')

async function availablePort() {
  const server = net.createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  await once(server, 'close')
  return port
}

async function startApi(port, schema, t) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    env: { ...process.env, APP_ORIGIN: '', PORT: String(port), PGOPTIONS: '-c search_path=' + schema },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exit = once(child, 'exit')
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await exit
  })

  let logs = ''
  child.stdout.on('data', (chunk) => { logs += chunk })
  child.stderr.on('data', (chunk) => { logs += chunk })
  const base = 'http://127.0.0.1:' + port
  const deadline = Date.now() + 6_000
  while (!logs.includes('Inventory API listening on ' + base)) {
    if (child.exitCode !== null || Date.now() >= deadline) throw new Error('API did not start: ' + logs)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  return async function request(path, { method = 'GET', json, status, origin, cookie } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
        ...(origin === undefined ? {} : { origin }),
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    })
    const body = await response.json()
    if (status !== undefined) {
      assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(body))
    }
    return { status: response.status, body, setCookie: response.headers.get('set-cookie') }
  }
}

async function testApi(t, setup = true) {
  const database = new Client({ connectionTimeoutMillis: 2_000 })
  await database.connect()
  const schema = 'inventory_test_' + randomBytes(8).toString('hex')
  t.after(async () => {
    try {
      await database.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    } finally {
      await database.end()
    }
  })
  await database.query('CREATE SCHEMA ' + schema)
  await database.query('SET search_path TO ' + schema)
  if (setup) {
    const schemaSql = await readFile('sql/schema.sql', 'utf8')
    await database.query(schemaSql)
    await database.query(schemaSql)
  }

  return startApi(await availablePort(), schema, t)
}

const password = 'test-password-only'

test('registration explains when the database schema is missing', { timeout: 15_000 }, async (t) => {
  const request = await testApi(t, false)
  await request('/ready', { status: 503 })
  const { body } = await request('/api/auth/register', {
    method: 'POST', json: { email: 'before-setup@example.test', password }, status: 503,
  })
  assert.match(body.error, /npm run db:setup/)
})

async function register(request, email) {
  const result = await request('/api/auth/register', { method: 'POST', json: { email, password }, status: 201 })
  assert.match(result.setCookie, /HttpOnly; SameSite=Strict/)
  return result.setCookie.split(';')[0]
}

async function createBusiness(request, cookie, name) {
  const result = await request('/api/organizations', { cookie, method: 'POST', json: { name }, status: 201 })
  assert.equal(result.body.role, 'admin')
  return '/api/organizations/' + result.body.id
}

test('MVP flows preserve inventory and financial history', { timeout: 30_000 }, async (t) => {
  const api = await testApi(t)
  const cookie = await register(api, 'store@example.test')
  const business = await createBusiness(api, cookie, 'Sample business')
  const request = (path, options) => api(path.replace(/^\/api\//, business + '/'), { ...options, cookie })
  const create = async (path, json) => (await request(path, { method: 'POST', json, status: 201 })).body
  const read = async (path) => (await request(path, { status: 200 })).body
  const post = async (path, status = 200, json) => (await request(path, { method: 'POST', status, json })).body
  const update = async (path, json, status = 200) => (await request(path, { method: 'PUT', json, status })).body

  await request('/health', { status: 200 })
  await request('/ready', { status: 200 })
  await request('/api/categories', { method: 'POST', json: { name: 'Denied' }, origin: 'https://example.test', status: 403 })
  const category = await create('/api/categories', { name: 'Stationery' })
  const productInput = {
    sku: 'pen-01', name: 'Blue pen', category_id: category.id, price_cents: 199,
    cost_cents: 100, low_stock_threshold: 2,
  }
  const pen = await create('/api/products', productInput)
  const notebook = await create('/api/products', { ...productInput, sku: 'NOTE-01', name: 'Notebook' })
  const penPath = '/api/products/' + pen.id
  assert.equal(pen.sku, 'PEN-01')
  await post('/api/products', 409, productInput)
  await create(penPath + '/movements', { kind: 'receipt', quantity_delta: 5, note: 'Opening delivery' })
  await post(penPath + '/movements', 409, { kind: 'issue', quantity_delta: -6, note: 'Too many' })
  const lowStock = await read('/api/products?stock=low&category=' + category.id)
  assert.deepEqual(lowStock.items.map((item) => item.sku), ['NOTE-01'])
  assert.equal((await read('/api/products?q=blue&limit=1')).total, 1)

  const client = await create('/api/clients', { name: 'Sample client', email: 'client@example.test' })
  const line = (product_id, quantity) => ({ product_id, quantity, unit_price_cents: 199 })
  const draft = (items) => ({ client_id: client.id, items, discount_cents: 1, tax_bps: 725 })
  const invoice = await create('/api/invoices', draft([line(pen.id, 2), line(notebook.id, 1)]))
  const invoicePath = '/api/invoices/' + invoice.id
  assert.equal((await read(penPath)).quantity, 5)
  assert.equal((await read('/api/analytics?days=7')).invoices, 0)

  await post(invoicePath + '/finalize', 409)
  assert.equal((await read(invoicePath)).status, 'draft')
  assert.equal((await read(penPath)).quantity, 5)
  assert.equal((await read(penPath + '/movements')).total, 1)

  const updated = await update(invoicePath, draft([line(pen.id, 2)]))
  assert.equal(updated.subtotal_cents, '398')
  assert.equal(updated.discount_cents, '1')
  assert.equal(updated.tax_cents, '29')
  assert.equal(updated.total_cents, '426')
  const finalized = await post(invoicePath + '/finalize')
  assert.equal(finalized.status, 'finalized')
  assert.equal(finalized.payment_status, 'unpaid')
  await post(invoicePath + '/finalize')
  assert.equal((await read(penPath)).quantity, 3)
  assert.equal((await read(penPath + '/movements')).items[0].invoice_id, invoice.id)
  await update(invoicePath, draft([line(pen.id, 1)]), 409)

  await request(invoicePath + '/payment', { method: 'PATCH', json: { payment_status: 'paid' }, status: 200 })
  await update('/api/clients/' + client.id, { name: 'Renamed client' })
  await update(penPath, { ...productInput, name: 'Renamed pen', cost_cents: 150 })
  const snapshot = await read(invoicePath)
  assert.equal(snapshot.payment_status, 'paid')
  assert.equal(snapshot.client_snapshot.name, 'Sample client')
  assert.equal(snapshot.items[0].product_name, 'Blue pen')
  const report = await read('/api/analytics?days=7')
  assert.equal(report.net_sales_cents, '397')
  assert.equal(report.gross_profit_cents, '197')
  assert.equal(report.units, '2')
  const history = await read('/api/clients/' + client.id + '/history')
  assert.equal(history.purchases, 1)
  assert.equal(history.spending_cents, '426')

  const competingDraft = { items: [line(pen.id, 3)] }
  const first = await create('/api/invoices', competingDraft)
  const second = await create('/api/invoices', competingDraft)
  const results = await Promise.all([first, second].map((draft) =>
    request('/api/invoices/' + draft.id + '/finalize', { method: 'POST' })))
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409])
  assert.equal((await read(penPath)).quantity, 0)
  assert.equal((await read(penPath + '/movements')).total, 3)

  const voided = await post(invoicePath + '/void', 200, { reason: 'Cancelled after the sale' })
  assert.equal(voided.status, 'void')
  assert.equal((await read(penPath)).quantity, 0)
  assert.equal((await read('/api/analytics?days=7')).net_sales_cents, '597')
  await create(penPath + '/movements', { kind: 'adjustment', quantity_delta: 2, note: 'Returned from invoice #' + invoice.id })
  assert.equal((await read(penPath)).quantity, 2)

  await post('/api/clients/' + client.id + '/archive')
  assert.equal((await read(invoicePath)).client_snapshot.name, 'Sample client')
  await post('/api/products/' + notebook.id + '/archive')
  assert.equal((await read('/api/products?status=archived')).total, 1)
})

test('accounts can switch datasets and invitations enforce business membership and roles', { timeout: 30_000 }, async (t) => {
  const request = await testApi(t)
  const owner = await register(request, ' Owner@example.test ')
  const colleague = await register(request, 'colleague@example.test')
  const outsider = await register(request, 'other@example.test')
  const first = await createBusiness(request, owner, 'First store')
  const second = await createBusiness(request, owner, 'Second store')
  const firstId = Number(first.split('/').at(-1))
  const secondId = Number(second.split('/').at(-1))
  const post = (path, cookie, json, status = 201) => request(path, { method: 'POST', cookie, json, status })
  const read = (path, cookie, status = 200) => request(path, { cookie, status })

  await read(first + '/products', undefined, 401)
  await read(first + '/products', outsider, 404)
  assert.deepEqual((await read('/api/organizations', owner)).body.items.map(({ id }) => id), [firstId, secondId])
  assert.deepEqual((await read('/api/organizations', colleague)).body.items, [])

  const { body: regularInvite } = await post(first + '/invitations', owner, { email: 'colleague@example.test', role: 'user' })
  await post('/api/invitations/accept', outsider, regularInvite, 404)
  await post('/api/invitations/accept', colleague, regularInvite, 200)
  await post('/api/invitations/accept', colleague, regularInvite, 404)
  await post(first + '/invitations', colleague, { email: 'other@example.test', role: 'admin' }, 403)
  await read(first + '/members', colleague, 403)
  await read(second + '/products', colleague, 404)
  const { body: adminInvite } = await post(second + '/invitations', owner, { email: 'colleague@example.test', role: 'admin' })
  await post('/api/invitations/accept', colleague, adminInvite, 200)
  assert.deepEqual((await read('/api/organizations', colleague)).body.items.map(({ role }) => role), ['user', 'admin'])
  assert.equal((await read(second + '/members', colleague)).body.members.length, 2)
  await post(second + '/invitations', colleague, { email: 'other@example.test', role: 'user' })
  const { body: roster } = await read(second + '/members', owner)
  assert.equal(roster.invitations.length, 1)
  await request(first + '/invitations/' + roster.invitations[0].id, { method: 'DELETE', cookie: owner, status: 200 })
  assert.equal((await read(second + '/members', owner)).body.invitations.length, 1)
  await request(second + '/invitations/' + roster.invitations[0].id, { method: 'DELETE', cookie: owner, status: 200 })
  assert.deepEqual((await read(second + '/members', owner)).body.invitations, [])

  const { body: category } = await post(first + '/categories', colleague, { name: 'Stationery' })
  await post(second + '/categories', owner, { name: 'Stationery' })
  const item = { sku: 'PEN', name: 'Pen', price_cents: 199, cost_cents: 100 }
  const { body: product } = await post(first + '/products', colleague, { ...item, category_id: category.id })
  await post(second + '/products', owner, { ...item, category_id: category.id }, 409)
  const { body: otherProduct } = await post(second + '/products', owner, item)
  assert.deepEqual((await read(second + '/products', colleague)).body.items.map(({ id }) => id), [otherProduct.id])
  await read(second + '/products/' + product.id, owner, 404)
  await read(second + '/products/' + product.id + '/movements', owner, 404)
  const receipt = { kind: 'receipt', quantity_delta: 5, note: 'Delivery' }
  await post(first + '/products/' + product.id + '/movements', colleague, receipt)
  await post(second + '/products/' + product.id + '/movements', owner, receipt, 404)
  const { body: client } = await post(first + '/clients', colleague, { name: 'First store client' })
  await read(second + '/clients/' + client.id, owner, 404)
  await read(second + '/clients/' + client.id + '/history', owner, 404)
  const items = [{ product_id: product.id, quantity: 1, unit_price_cents: 199 }]
  await post(second + '/invoices', owner, { items }, 409)
  await post(second + '/invoices', owner, { client_id: client.id, items: [] }, 409)
  const { body: invoice } = await post(first + '/invoices', colleague, { items, client_id: client.id })
  await post(second + '/invoices/' + invoice.id + '/finalize', owner, undefined, 404)
  await post(first + '/invoices/' + invoice.id + '/finalize', colleague, undefined, 200)
  const colleagueId = roster.members.find((member) => member.email === 'colleague@example.test').id
  const activityPath = '/members/' + colleagueId + '/activity'
  for (let attempt = 0; attempt < 2; attempt++) {
    await request(first + '/invoices/' + invoice.id + '/payment', {
      method: 'PATCH', cookie: colleague, json: { payment_status: 'paid' }, status: 200,
    })
  }
  await read(first + activityPath, colleague, 403)
  await read(first + activityPath, outsider, 404)
  const { body: memberActivity } = await read(first + activityPath, owner)
  assert.equal(memberActivity.member.role, 'user')
  assert.deepEqual(memberActivity.items.map(({ action }) => action), [
    'Marked invoice paid', 'Finalized invoice', 'Created invoice draft', 'Added client', 'Received stock', 'Joined business',
  ])
  assert.equal(memberActivity.items[0].subject_id, invoice.id)
  const { body: pagedActivity } = await read(first + activityPath + '?limit=1&page=2', owner)
  assert.equal(pagedActivity.total, 6)
  assert.equal(pagedActivity.items[0].action, 'Finalized invoice')
  const { body: adminActivity } = await read(second + activityPath, owner)
  assert.deepEqual(adminActivity.items.map(({ action }) => action), ['Invited member', 'Joined business'])
  assert.match(adminActivity.items[0].detail, /other@example.test/)
  assert.equal(Object.hasOwn(adminActivity.items[0], 'token_hash'), false)
  const ownerId = roster.members.find((member) => member.email === 'owner@example.test').id
  const { body: ownerActivity } = await read(second + '/members/' + ownerId + '/activity', owner)
  assert.deepEqual(ownerActivity.items.map(({ action }) => action), ['Revoked invitation', 'Invited member'])
  assert.equal((await read(first + '/analytics', colleague)).body.net_sales_cents, '199')
  assert.equal((await read(second + '/analytics', colleague)).body.net_sales_cents, '0')

  await post('/api/auth/logout', colleague, undefined, 200)
  await read(first + '/products', colleague, 401)
  await post('/api/auth/login', undefined, { email: 'colleague@example.test', password: 'invalid' }, 401)
  const login = await post('/api/auth/login', undefined, { email: 'COLLEAGUE@example.test', password }, 200)
  const newCookie = login.setCookie.split(';')[0]
  assert.notEqual(newCookie, colleague)
  assert.equal((await read('/api/auth/session', newCookie)).body.user.email, 'colleague@example.test')
  await read(first + '/products', newCookie)
})

test('client locations are scoped and finalized invoices preserve their billing details', { timeout: 30_000 }, async (t) => {
  const request = await testApi(t)
  const cookie = await register(request, 'billing@example.test')
  const business = await createBusiness(request, cookie, 'Billing test')
  const otherBusiness = await createBusiness(request, cookie, 'Another dataset')
  const send = async (path, method, json, status) =>
    (await request(business + path, { cookie, method, json, status })).body
  const post = (path, json, status = 201) => send(path, 'POST', json, status)
  const get = (path, status = 200) => send(path, 'GET', undefined, status)
  const put = (path, json, status = 200) => send(path, 'PUT', json, status)

  const chain = await post('/clients', {
    name: 'Restaurant Chain', email: 'hq@example.test',
    additional_emails: ['Purchasing@example.test', 'purchasing@example.test', 'HQ@example.test'],
  })
  assert.deepEqual(chain.additional_emails, ['purchasing@example.test'])
  const chainPath = '/clients/' + chain.id
  assert.deepEqual((await put(chainPath, { name: chain.name, email: chain.email })).additional_emails,
    ['purchasing@example.test'])
  const unrelated = await post('/clients', { name: 'Another client' })
  const branch = await post(chainPath + '/locations', {
    name: 'Downtown', contact_name: 'Branch Manager', email: 'downtown@example.test',
    additional_emails: ['orders@example.test'], billing_address: '18 Sample Avenue',
  })
  const branchPath = chainPath + '/locations/' + branch.id
  await post(chainPath + '/locations', { name: 'Uptown', email: 'uptown@example.test' })
  assert.deepEqual((await get(chainPath + '/locations')).items.map(({ name }) => name), ['Downtown', 'Uptown'])
  assert.deepEqual((await get(chainPath)).locations.map(({ name }) => name), ['Downtown', 'Uptown'])
  assert.deepEqual((await get('/clients/' + unrelated.id)).locations, [])
  assert.equal((await get('/clients?q=orders%40example.test')).items[0].location_count, 2)
  assert.equal((await get('/clients?q=uptown')).items[0].id, chain.id)
  await request(otherBusiness + chainPath + '/locations', { cookie, status: 404 })
  await put('/clients/' + unrelated.id + '/locations/' + branch.id, { name: 'Wrong parent' }, 404)

  const product = await post('/products', { name: 'Receipt roll', sku: 'ROLL', price_cents: 500, cost_cents: 200 })
  await post('/products/' + product.id + '/movements', { kind: 'receipt', quantity_delta: 5, note: 'Delivery' })
  const draft = { client_id: chain.id, client_location_id: branch.id,
    items: [{ product_id: product.id, quantity: 1, unit_price_cents: 500 }] }
  await post('/invoices', { ...draft, client_id: unrelated.id }, 409)
  await post('/invoices', { ...draft, client_id: null }, 409)

  const invoice = await post('/invoices', draft)
  const invoicePath = '/invoices/' + invoice.id
  assert.equal(invoice.client_location_name, 'Downtown')
  const edited = await put(invoicePath, { client_id: chain.id, items: draft.items })
  assert.equal(edited.client_location_id, branch.id)
  const finalized = await post(invoicePath + '/finalize', undefined, 200)
  assert.equal(finalized.client_snapshot.name, 'Restaurant Chain')
  assert.equal(finalized.client_snapshot.location_name, 'Downtown')
  assert.equal(finalized.client_snapshot.email, 'downtown@example.test')
  assert.equal(finalized.client_snapshot.billing_address, '18 Sample Avenue')
  assert.deepEqual(finalized.client_snapshot.additional_emails, ['orders@example.test'])

  const pending = await post('/invoices', draft)
  await put(branchPath, { name: 'Renamed branch', email: 'new@example.test', billing_address: 'New address' })
  await post(branchPath + '/archive', undefined, 200)
  assert.equal((await get(invoicePath)).client_location_name, 'Downtown')
  assert.equal((await get(invoicePath)).client_snapshot.billing_address, '18 Sample Avenue')
  assert.equal((await get('/invoices?q=downtown')).items[0].id, finalized.id)
  assert.equal((await get(chainPath + '/history')).items.find((item) => item.id === invoice.id).client_location_name, 'Downtown')
  await post('/invoices/' + pending.id + '/finalize', undefined, 409)
  assert.equal((await get('/products/' + product.id)).quantity, 4)
  await put('/invoices/' + pending.id, { ...draft, client_location_id: null })
  const mainBilling = await post('/invoices/' + pending.id + '/finalize', undefined, 200)
  assert.equal(mainBilling.client_snapshot.email, 'hq@example.test')
  assert.equal(mainBilling.client_location_name, null)

  const invoiceLine = { product_id: product.id, quantity: 1, unit_price_cents: 1_700 }
  const highest = await post('/invoices', { client_id: chain.id, items: [invoiceLine] })
  await send(invoicePath + '/payment', 'PATCH', { payment_status: 'paid' }, 200)
  const match = await get(chainPath + '/history?status=finalized&payment=paid&location=' + branch.id
    + '&min_total_cents=500&max_total_cents=500')
  assert.deepEqual(match.items.map((item) => item.id), [invoice.id])
  assert.equal(match.spending_cents, '500')
  assert.equal(match.purchases, 1)
  assert.deepEqual((await get(chainPath + '/history?location=main&sort=price_desc')).items.map((item) => item.id),
    [highest.id, pending.id])
  assert.deepEqual((await get('/invoices?sort=oldest&limit=1&page=2')).items.map((item) => item.id), [pending.id])
  assert.deepEqual((await get('/invoices?sort=price_desc&limit=1')).items.map((item) => item.id), [highest.id])
  assert.deepEqual((await get('/invoices?sort=price_asc&limit=1')).items.map((item) => item.id), [pending.id])
  await get('/invoices?min_total_cents=900&max_total_cents=400', 400)
  await get('/invoices?min_total_cents=4.50', 400)
  await get('/invoices?max_total_cents=9223372036854775808', 400)

  const category = await post('/categories', { name: 'Kitchen supplies' })
  const stocked = await post('/products', { name: 'Tongs', sku: 'TONGS', price_cents: 600,
    cost_cents: 300, category_id: category.id })
  await post('/products/' + stocked.id + '/movements', { kind: 'receipt', quantity_delta: 6, note: 'Delivery' })
  const archived = await post('/products', { name: 'Old tongs', sku: 'OLD', price_cents: 500,
    cost_cents: 250, category_id: category.id })
  await post('/products/' + archived.id + '/movements', { kind: 'receipt', quantity_delta: 9, note: 'Delivery' })
  await post('/products/' + archived.id + '/archive', undefined, 200)
  const categoryReport = await get('/analytics?days=7')
  assert.deepEqual(categoryReport.categories, [{ category_name: null, units: '2', line_sales_cents: '1000' }])
  assert.deepEqual(categoryReport.category_stock, [{ category_name: 'Kitchen supplies', units: '6' }, { category_name: null, units: '3' }])
  assert.deepEqual((await get('/analytics?days=90')).category_stock, categoryReport.category_stock)
  assert.deepEqual((await request(otherBusiness + '/analytics', { cookie, status: 200 })).body.category_stock, [])
})
