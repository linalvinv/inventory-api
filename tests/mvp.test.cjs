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
    env: { ...process.env, PORT: String(port), PGOPTIONS: '-c search_path=' + schema },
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

  return async function request(path, { method = 'GET', json, status, origin } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
        ...(origin === undefined ? {} : { origin }),
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    })
    const body = await response.json()
    if (status !== undefined) {
      assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(body))
    }
    return { status: response.status, body }
  }
}

test('MVP flows preserve inventory and financial history', { timeout: 30_000 }, async (t) => {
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
  const schemaSql = await readFile('sql/schema.sql', 'utf8')
  await database.query(schemaSql)
  await database.query(schemaSql)

  const request = await startApi(await availablePort(), schema, t)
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
