import type { PoolClient } from 'pg'
import pool = require('../config/database')

async function transaction<Result>(work: (client: PoolClient) => Promise<Result>): Promise<Result> {
  const client = await pool.connect()
  let rollbackFailed = false

  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      rollbackFailed = true
    }
    throw error
  } finally {
    client.release(rollbackFailed)
  }
}

export = transaction
