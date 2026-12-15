const assert = require('node:assert/strict')
const { test } = require('node:test')
require('tsx/cjs')
const { createDemoTransport } = require('../web/src/demo/store.ts')

test('each sample business has a distinct catalog, customers, sales and accessible member history', async () => {
  const request = createDemoTransport()
  const { items } = await request('/organizations', 'GET')
  assert.equal(items.length, 3)
  const totals = new Set()
  const customerNames = new Set()
  const skus = new Set()
  for (const org of items) {
    const get = (path) => request('/organizations/' + org.id + path, 'GET')
    const { members } = await get('/members')
    assert.deepEqual(new Set(members.map(member => member.role)), new Set(['admin', 'user']))
    for (const member of members) {
      const log = await get('/members/' + member.id + '/activity?limit=100')
      const times = log.items.map(entry => entry.created_at)
      assert.deepEqual(times, [...times].sort().reverse())
      assert.ok(times.every(time => Date.parse(time) <= Date.now()))
      assert.ok(new Set(times.map(time => time.slice(0, 10))).size >= 3)
      assert.ok(new Set(times.map(time => time.slice(11, 16))).size >= 3)
      assert.ok(new Set(log.items.map(entry => entry.action)).size >= 3)
    }
    const clients = await get('/clients?status=all')
    assert.ok(clients.items.some(client => client.archived_at))
    assert.ok(clients.items.some(client => !client.location_count))
    for (const { name } of clients.items) {
      assert.ok(!customerNames.has(name))
      customerNames.add(name)
    }
    let archivedBranch = false
    for (const chain of clients.items.filter(client => client.location_count >= 2)) {
      const { locations } = await get('/clients/' + chain.id)
      archivedBranch ||= locations.some(location => location.archived_at)
      for (const location of ['main', ...locations.map(item => item.id)]) {
        const history = await get('/clients/' + chain.id + '/history?location=' + location)
        assert.ok(history.purchases > 0)
        assert.ok(history.items.every(item => item.client_location_id === (location === 'main' ? null : location)))
      }
    }
    assert.ok(archivedBranch)
    const products = await get('/products?status=all')
    for (const { id, sku, quantity } of products.items) {
      assert.ok(!skus.has(sku))
      skus.add(sku)
      const movements = await get('/products/' + id + '/movements?limit=100')
      let balance = 0
      for (const movement of movements.items.reverse()) {
        balance += movement.quantity_delta
        assert.equal(movement.quantity_after, balance)
      }
      assert.equal(quantity, balance)
    }
    const week = await get('/analytics?days=7')
    const month = await get('/analytics?days=30')
    const quarter = await get('/analytics?days=90')
    assert.ok(week.invoices > 0 && week.invoices < month.invoices && month.invoices < quarter.invoices)
    assert.ok(month.out_of_stock > 0 && month.low_stock > month.out_of_stock)
    totals.add(month.net_sales_cents)
  }
  assert.equal(totals.size, 3)
})

test('sample invoices cover every filter combination and all drafts can be finalized', async () => {
  const request = createDemoTransport()
  const { items } = await request('/organizations', 'GET')
  for (const org of items) {
    const path = '/organizations/' + org.id + '/invoices'
    const { items: invoices } = await request(path + '?limit=100', 'GET')
    assert.ok(invoices.some(invoice => invoice.client_id === null))
    assert.ok(invoices.some(invoice => invoice.tax_bps > 0))
    assert.ok(invoices.some(invoice => Number(invoice.discount_cents) > 0))
    for (const status of ['draft', 'finalized', 'void']) {
      for (const payment of ['paid', 'unpaid']) {
        const result = await request(path + '?status=' + status + '&payment=' + payment, 'GET')
        assert.ok(result.total > 0, org.name + ' ' + status + ' ' + payment)
      }
    }
    for (const draft of invoices.filter(invoice => invoice.status === 'draft')) {
      const finalized = await request(path + '/' + draft.id + '/finalize', 'POST')
      assert.equal(finalized.status, 'finalized')
      assert.equal(finalized.payment_status, draft.payment_status)
    }
  }
})
