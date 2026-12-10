const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { Client } = require('pg')

async function main() {
  const sql = await readFile(join(__dirname, '../sql/schema.sql'), 'utf8')
  const client = new Client({ connectionTimeoutMillis: 2_000 })

  try {
    await client.connect()
    await client.query(sql)
    console.log('Inventory database schema is ready.')
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error('Could not apply the database schema:', error.message)
  process.exitCode = 1
})
