import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { ClientPage, ClientsPage, NewClient } from './clients'
import { Dashboard, Reports } from './dashboard'
import { InventoryPage, NewProduct, ProductPage } from './inventory'
import { EditInvoice, InvoicePage, InvoicesPage, NewInvoice } from './invoices'
import { Header } from './ui'
import './styles.css'

const navigation = [
  { to: '/', text: 'Overview' },
  { to: '/inventory', text: 'Inventory' },
  { to: '/clients', text: 'Clients' },
  { to: '/invoices', text: 'Invoices' },
  { to: '/reports', text: 'Reports' },
]

function Application() {
  return <BrowserRouter>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <div className="layout">
      <aside className="sidebar">
        <Link className="brand" to="/">Inventory<span aria-hidden="true">.</span></Link>
        <nav aria-label="Main navigation">
          {navigation.map((item) => <NavLink key={item.to} to={item.to} end={item.to === '/'}>
            {item.text}
          </NavLink>)}
        </nav>
      </aside>
      <main id="main-content" className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/inventory/new" element={<NewProduct />} />
          <Route path="/inventory/:id" element={<ProductPage />} />
          <Route path="/clients" element={<ClientsPage />} />
          <Route path="/clients/new" element={<NewClient />} />
          <Route path="/clients/:id" element={<ClientPage />} />
          <Route path="/invoices" element={<InvoicesPage />} />
          <Route path="/invoices/new" element={<NewInvoice />} />
          <Route path="/invoices/:id" element={<InvoicePage />} />
          <Route path="/invoices/:id/edit" element={<EditInvoice />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="*" element={<Header title="Page not found" actions={<Link className="button" to="/">Back to overview</Link>} />} />
        </Routes>
      </main>
    </div>
  </BrowserRouter>
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
createRoot(root).render(<Application />)
