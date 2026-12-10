import type { PoolClient } from 'pg'
import http = require('../middleware/http')

type StockKind = 'receipt' | 'issue' | 'adjustment' | 'sale'
type StockBalance = { id: number; quantity: number }

async function recordStockChange(
  client: PoolClient,
  product: StockBalance,
  delta: number,
  kind: StockKind,
  note: string,
  invoiceId: number | null = null,
) {
  const quantity = product.quantity + delta
  if (quantity < 0) {
    throw new http.HttpError(409, 'Insufficient stock for this operation')
  }
  if (quantity > 2_147_483_647) {
    throw new http.HttpError(400, 'The resulting quantity is too large')
  }

  await client.query(
    'UPDATE products SET quantity = $2, updated_at = now() WHERE id = $1',
    [product.id, quantity],
  )
  const movement = await client.query(
    `INSERT INTO stock_movements (product_id, quantity_delta, quantity_after, kind, note, invoice_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [product.id, delta, quantity, kind, note, invoiceId],
  )
  return movement.rows[0]
}

export = { recordStockChange }
