# Inventory

A local application for managing stock, clients, and invoices for in-person sales.

## Run the app

Use Node.js 26 and start your PostgreSQL server before running the app. On Debian or Ubuntu, the default service can be started with `sudo service postgresql start`. If you do not already have a `.env`, create one from `.env.example` and enter your local PostgreSQL credentials. The default database and role names are `inventory_db` and `inventory_user`.

```bash
npm ci
npm run db:setup
npm run build
npm start
```

Open [the app on port 3001](http://127.0.0.1:3001). Set `PORT=3002` before `npm start` if that port is already in use. The server binds to loopback.

For development, run `npm run dev` and `npm run dev:web` in separate terminals. Vite prints the browser address. If Express runs on a different port, start Vite with that port as `API_PORT`. Registration and sign-in use PostgreSQL. If they fail, check `pg_isready -h 127.0.0.1 -p 5432` (or use the host and port from `.env`), then run `npm run db:setup` to apply the schema.

To share the app across devices, put the production server behind an HTTPS reverse proxy that preserves the original `Host` header. Set `APP_ORIGIN` to the exact HTTPS origin, such as `https://inventory.example.com`, without a trailing slash. This enables secure session cookies and limits API requests to that address. Share invitation links from the HTTPS site.

## Deploy the portfolio demo to Vercel

The static demo uses fictional data and runs in the browser. It has a public landing page with shortcuts to the inventory, invoice, and member workflows.

```bash
npm ci
npm run build:demo
npm run preview:demo
```

1. Push the repository to GitHub. In a Vercel Hobby account, choose **Add New**, then **Project**, and import the repository.
2. Leave **Root Directory** at the repository root and use Node.js 26. The root `vercel.json` sets the Vite preset, the `npm run build:demo` command, the `web/dist-demo` output directory, and routing for nested demo URLs.
3. Leave **Environment Variables** empty. To show a **View source** link, set the optional `VITE_SOURCE_URL` to the HTTPS URL of your public repository.
4. Click **Deploy**. Open the production URL in a private window and refresh a nested demo page to verify public access and routing. Use the production URL as your résumé link.

The demo build and preview can run without PostgreSQL or Express. See the [Vercel Vite guide](https://vercel.com/docs/frameworks/frontend/vite) for SPA routing.

## Accounts and businesses

- Open `/demo` and use the **Business** menu to switch between Northline Supply (office supplies), Fern & Field (garden supplies), and Cascade Packaging (restaurant packaging). Each has its own clients, sales, stock, and team. The demo visitor is an admin in all three so you can open any member’s activity log. Changes reset when you refresh, exit, or select **Reset demo**.
- Create an account with an email and a password of at least 12 characters. Create a business from **Your businesses**, then use the sidebar to switch between the businesses you belong to. Each business has its own products, categories, clients, invoices, and reports.
- The person who creates a business becomes an **Admin**. Both **Admin** and **User** can use the business's operational features. Admins can also view the roster and create or revoke invitations.
- From **Members**, enter the invitee's email and role and share the generated link. The invitee signs in or registers with that email and accepts the invitation. Links expire after seven days and can be used once. Create a new link to replace an existing one.
- Admins can select a member's email in **Members** to view their activity in that business. The log includes invoice and payment changes, invitations, stock movements, and client and location edits. Run `npm run db:setup` to enable logging on an existing database. Activity is recorded from that point forward.

### Upgrade an existing database

Run `npm run db:setup` with the existing database configured in `.env`. The migration groups your current records in a business named **Existing inventory**. Create an account in the app for the person who should administer that business, then run the following command with their email from the machine that runs the database setup.

```bash
npm run db:claim -- owner@example.com
```

Refresh **Your businesses** to open the imported inventory.

## Workflows

- Create categories and products, receive or issue inventory, and review the movement history. Each stock change records its signed quantity, resulting balance, and reason.
- Add locations from a client’s detail page to give branches their own contacts and billing addresses. Enter extra email addresses separated by commas on a client or location. In Northline Supply, open **Clients** and select **Harbor Table Restaurants** to compare invoices for the main office, two active branches, and an archived kiosk.
- Create a client or use a walk-in invoice. Add line items and enter any fixed USD discount and applicable tax percentage. Saving a draft leaves stock available. Finalizing checks available stock and records all deductions in one transaction.
- Select a client’s location on an invoice to use that branch’s contact and address. **Main billing details** uses the parent client. Finalized invoices retain the billing details recorded at the time of sale.
- Track paid or unpaid status separately from finalization. Print a finalized invoice or save it as a PDF from the browser print dialog. Void a finalized invoice with a reason. Record physically returned stock as an adjustment with the invoice number in its reference.
- Use the overview and reports to check low stock, net sales before tax, units sold, and estimated gross profit. Reports use finalized sales and exclude voided invoices. Estimates use the acquisition costs recorded when each sale was finalized.
- Filter invoices by status, payment, and total in Overview, Invoices, and a client’s invoice history. Sort by date or total. In a client’s history, choose a location or the main billing details to narrow the list and its totals.
- The category sales pie chart uses sales before discounts and tax for the selected period. The stock pie chart shows current on-hand units by category for active products.

Monetary values are stored in integer cents. The application applies the invoice-level discount before tax and rounds tax once to the nearest cent, with half cents rounded up. The tax rate comes from the operator.

## Verify

```bash
npm run typecheck
npm test
```

The integration tests need a local PostgreSQL role that can create a schema. They create and remove isolated test schemas and cover account sessions, role-based invitations, business data separation, stock auditing, invoice totals, financial snapshots, and competing sales.
