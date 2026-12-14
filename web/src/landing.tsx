import { Link } from 'react-router-dom'
import { PublicHeader } from './ui'

export function Landing() {
  return <div className="landing">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <PublicHeader><Link className="button secondary" to="/login">Sign in</Link></PublicHeader>
    <main id="main-content" className="landing-content">
      <section className="hero">
        <h1>Stock, clients,<br />and sales <em>in sync.</em></h1>
        <p>Track inventory, create invoices, and give your team a shared workspace for each business.</p>
        <div className="actions">
          <Link className="button" to="/register">Create an account</Link>
          <Link className="button secondary" to="/demo">Try the demo</Link>
        </div>
      </section>
    </main>
  </div>
}
