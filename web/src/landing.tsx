import { Link } from 'react-router-dom'
import { demoOverviewPath } from './demo/data'
import { PublicHeader } from './ui'

const workflows = [
  { path: '/inventory', title: 'Receive inventory', description: 'Choose a product and record a delivery in its stock history.' },
  { path: '/invoices', title: 'Finalize an invoice', description: 'Open a draft and see how finalizing it updates stock.' },
  { path: '/members', title: 'Review member activity', description: 'Open a member’s log to see payments, invitations, and stock changes.' },
]

export function Landing({ demoOnly = false }: { demoOnly?: boolean }) {
  const source = import.meta.env.VITE_SOURCE_URL
  return <div className="landing">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <PublicHeader>
      {!demoOnly && <Link className="button secondary" to="/login">Sign in</Link>}
      {demoOnly && source?.startsWith('https://') && <a className="button secondary" href={source}>View source</a>}
    </PublicHeader>
    <main id="main-content" className="landing-content">
      <section className="hero">
        <h1>Stock, clients,<br />and sales <em>in sync.</em></h1>
        <p>{demoOnly
          ? 'Switch between an office supplier, a garden wholesaler, and a restaurant packaging company. Sample data resets on refresh.'
          : 'Track inventory, create invoices, and give your team a shared workspace for each business.'}</p>
        <div className="actions">
          {!demoOnly && <Link className="button" to="/register">Create an account</Link>}
          <Link className={demoOnly ? 'button' : 'button secondary'} to="/demo">{demoOnly ? 'Open demo' : 'Try the demo'}</Link>
        </div>
      </section>
      {demoOnly && <section aria-labelledby="workflow-heading">
        <h2 id="workflow-heading" className="demo-workflow-heading">Try a workflow</h2>
        <div className="demo-workflows">
          {workflows.map(({ path, title, description }) => <article key={path} className="landing-demo">
            <h3><Link className="text-link" to={demoOverviewPath + path}>{title}</Link></h3>
            <p>{description}</p>
          </article>)}
        </div>
      </section>}
    </main>
  </div>
}
