import pg = require('pg')

const pool = new pg.Pool({ connectionTimeoutMillis: 2_000 })

pool.on('error', () => {
  console.error('PostgreSQL idle connection failed')
})

export = pool
