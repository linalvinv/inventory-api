import express = require('express')
import fs = require('node:fs')
import path = require('node:path')
import pool = require('./config/database')
import http = require('./middleware/http')
import inventory = require('./routes/inventory')
import clients = require('./routes/clients')
import invoices = require('./routes/invoices')
import analytics = require('./routes/analytics')
import auth = require('./routes/auth')
import access = require('./middleware/access')
import organizations = require('./routes/organizations')

const app = express()
const host = '127.0.0.1'
const port = Number(process.env.PORT ?? 3001)
const readinessQuery = { text: 'SELECT client_location_id FROM invoices LIMIT 0', query_timeout: 2_000 }

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be an integer between 1 and 65535')
}

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' })
})

app.get('/ready', async (_request, response) => {
  try {
    await pool.query(readinessQuery)
  } catch {
    response.status(503).json({ status: 'unavailable' })
    return
  }

  response.status(200).json({ status: 'ready' })
})

const api = express.Router()
api.use(http.sameOriginApi, express.json({ limit: '64kb' }), (_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})
api.use(auth)
api.use(access.requireUser, organizations.accounts)
api.use('/organizations/:organizationId', access.requireOrganization,
  organizations.members, inventory, clients, invoices, analytics)
app.use('/api', api)
app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'Endpoint not found' })
})

const webRoot = path.resolve(__dirname, '../web/dist')
const webIndex = path.join(webRoot, 'index.html')
if (fs.existsSync(webIndex)) {
  app.use(express.static(webRoot))
  app.get('/{*location}', (_request, response) => response.sendFile(webIndex))
}

app.use(http.handleError)

app.listen(port, host).once('listening', () => {
  console.log(`Inventory API listening on http://${host}:${port}`)
})
