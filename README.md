# Inventory

A local application for managing stock, clients, and invoices for in-person sales.

## Run the app

Use Node.js 26 and a local PostgreSQL database. If you do not already have a `.env`, create one from `.env.example` and enter your local PostgreSQL credentials. The default database and role names are `inventory_db` and `inventory_user`.

```bash
npm ci
npm run db:setup
npm run build
npm start
```

Open [the app on port 3001](http://127.0.0.1:3001). Set `PORT=3002` before `npm start` if that port is already in use. The server binds to loopback. Add authentication and authorization before using it on a shared network or exposing it publicly.

For development, run `npm run dev` and `npm run dev:web` in separate terminals. Vite prints the browser address. If Express runs on a different port, start Vite with that port as `API_PORT`.

## Workflows

- Create categories and products, receive or issue inventory, and review the movement history. Each stock change records its signed quantity, resulting balance, and reason.
- Create a client or use a walk-in invoice. Add line items and enter any fixed USD discount and applicable tax percentage. Saving a draft leaves stock available. Finalizing checks available stock and records all deductions in one transaction.
- Track paid or unpaid status separately from finalization. Print a finalized invoice or save it as a PDF from the browser print dialog. Void a finalized invoice with a reason. Record physically returned stock as an adjustment with the invoice number in its reference.
- Use the overview and reports to check low stock, net sales before tax, units sold, and estimated gross profit. Reports use finalized sales and exclude voided invoices. Estimates use the acquisition costs recorded when each sale was finalized.

Monetary values are stored in integer cents. The application applies the invoice-level discount before tax and rounds tax once to the nearest cent, with half cents rounded up. The tax rate comes from the operator.

## Verify

```bash
npm run typecheck
npm test
```

The integration test needs a local PostgreSQL role that can create a schema. It creates and removes a uniquely named test schema and covers stock auditing, invoice totals, financial snapshots, failed and repeated finalization, and competing sales.
