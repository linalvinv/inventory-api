import { useContext, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useAction, useResource, useSave, WorkspaceScope } from './api'
import { ClientPage, ClientsPage, NewClient } from './clients'
import { Dashboard, Reports } from './dashboard'
import { InventoryPage, NewProduct, ProductPage } from './inventory'
import { EditInvoice, InvoicePage, InvoicesPage, NewInvoice } from './invoices'
import { MemberActivity } from './member-activity'
import type { Invitation, Member, Organization, User } from './models'
import { Badge, date, Feedback, Field, Header, Panel, PublicHeader, WorkspaceLink } from './ui'

type BusinessSession = { user: User } & (
  { signOut: () => Promise<void>; demo?: never } |
  { demo: { reset: () => void; demoOnly: boolean }; signOut?: never }
)

type BusinessContext = BusinessSession & {
  organizations: Organization[]
  add: (organization: Organization) => void
}

const navigation = [
  { to: '', label: 'Overview' },
  { to: '/inventory', label: 'Inventory' },
  { to: '/clients', label: 'Clients' },
  { to: '/invoices', label: 'Invoices' },
  { to: '/reports', label: 'Reports' },
]

function businessPath(id: number | string, demo?: BusinessSession['demo']) {
  return (demo ? '/demo' : '') + '/organizations/' + id
}

function SignOut({ signOut, sidebar }: { signOut: () => Promise<void>; sidebar?: boolean }) {
  const action = useAction()
  return <div className={sidebar ? 'sidebar-signout' : undefined}>
    <button type="button" className={sidebar ? 'sidebar-button' : 'button secondary'} disabled={action.busy}
      onClick={() => void action.run(signOut)}>Sign out</button>
    <Feedback error={action.error} />
  </div>
}

function DemoNotice({ reset }: { reset: () => void }) {
  return <section className="demo-notice screen-only" aria-label="Demo workspace">
    <div><strong>Demo workspace</strong><p>Sample data resets when you leave or refresh.</p></div>
    <div className="actions">
      <button type="button" className="button secondary" onClick={reset}>Reset demo</button>
      <Link className="text-link" to="/">Exit demo</Link>
    </div>
  </section>
}

export function BusinessAccess(session: BusinessSession) {
  const list = useResource<{ items: Organization[] }>('/organizations')
  if (!list.data) return <>
    <PublicHeader home={session.demo ? '/' : '/businesses'}>{session.signOut && <SignOut signOut={session.signOut} />}</PublicHeader>
    <main className="business-directory">
      <Feedback loading={!list.error} error={list.error} />
      {list.error && <button type="button" className="button" onClick={list.reload}>Retry</button>}
    </main>
  </>
  const organizations = list.data.items
  const context: BusinessContext = {
    ...session, organizations,
    add: (organization) => list.update({
      items: [...organizations, organization].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id),
    }),
  }
  return <Outlet context={context} />
}

export function Businesses() {
  const { user, organizations, add, signOut, demo } = useOutletContext<BusinessContext>()
  const save = useSave()
  const action = useAction()
  const navigate = useNavigate()

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name')
    void action.run(async () => {
      const business = await save<Organization>('/organizations', 'POST', { name })
      add(business)
      navigate(businessPath(business.id, demo))
    })
  }

  return <>
    <PublicHeader home={demo ? '/' : '/businesses'}>
      {signOut && <SignOut signOut={signOut} />}
      {demo && !demo.demoOnly && <Link className="button" to="/register">Create an account</Link>}
    </PublicHeader>
    <main className="business-directory">
      {demo && <DemoNotice reset={demo.reset} />}
      <Header title="Your businesses" description={user.email} />
      <div className="directory-columns">
        <section className="business-list" aria-label="Available businesses">
          {organizations.map((organization) => <Link className="business-card" key={organization.id} to={businessPath(organization.id, demo)}>
            <strong>{organization.name}</strong>
            <Badge tone={organization.role === 'admin' ? 'green' : 'neutral'}><span className="capitalize">{organization.role}</span></Badge>
          </Link>)}
          {!organizations.length && <Panel>
            <div className="panel-body">
              <h2>No businesses yet</h2>
              <p>Create a business or open an invitation from a business admin.</p>
            </div>
          </Panel>}
        </section>
        <Panel title="Create a business">
          <form className="panel-body business-form" onSubmit={create}>
            <Field label="Business name"><input name="name" required maxLength={100} /></Field>
            <Feedback error={action.error} />
            <button type="submit" className="button" disabled={action.busy}>Create business</button>
          </form>
        </Panel>
      </div>
    </main>
  </>
}

export function LegacyWorkspaceRoute() {
  const { organizations } = useOutletContext<BusinessContext>()
  const location = useLocation()
  const organization = organizations.length === 1 ? organizations[0] : undefined
  return <Navigate replace to={organization
    ? businessPath(organization.id) + location.pathname + location.search + location.hash : '/businesses'} />
}

export function BusinessWorkspace() {
  const { organizations, user, signOut, demo } = useOutletContext<BusinessContext>()
  const { organizationId } = useParams()
  const organization = organizations.find(({ id }) => String(id) === organizationId)
  const navigate = useNavigate()
  const scope = useContext(WorkspaceScope)
  const directory = demo ? '/demo/businesses' : '/businesses'
  if (!organization) return <>
    <PublicHeader home={demo ? '/' : '/businesses'}>{signOut && <SignOut signOut={signOut} />}</PublicHeader>
    <main className="business-directory">
      {demo && <DemoNotice reset={demo.reset} />}
      <Header title="Business not found" actions={<Link className="button" to={directory}>Your businesses</Link>} />
    </main>
  </>
  const prefix = businessPath(organization.id, demo)
  const admin = organization.role === 'admin'
  return <WorkspaceScope.Provider key={organization.id} value={{ ...scope, prefix }}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <div className="layout">
      <aside className="sidebar">
        <Link className="brand" to={demo ? '/' : prefix}>Inventory<span aria-hidden="true">.</span></Link>
        <div className="workspace-select">
          <Field label="Business">
            <select value={organization.id} onChange={(event) => navigate(businessPath(event.target.value, demo))}>
              {organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Link to={directory}>All businesses</Link>
        </div>
        <nav aria-label="Main navigation">
          {navigation.map(({ to, label }) => <NavLink key={to} to={prefix + to} end={!to}>{label}</NavLink>)}
          {admin && <NavLink to={prefix + '/members'}>Members</NavLink>}
        </nav>
        <div className="workspace-account">
          <p className="workspace-email">{user.email}</p>
          <p className="workspace-role capitalize">{organization.role}</p>
          {signOut && <SignOut signOut={signOut} sidebar />}
        </div>
      </aside>
      <main id="main-content" className="content">
        {demo && <DemoNotice reset={demo.reset} />}
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="inventory/new" element={<NewProduct />} />
          <Route path="inventory/:id" element={<ProductPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/new" element={<NewClient />} />
          <Route path="clients/:id" element={<ClientPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/new" element={<NewInvoice />} />
          <Route path="invoices/:id" element={<InvoicePage />} />
          <Route path="invoices/:id/edit" element={<EditInvoice />} />
          <Route path="reports" element={<Reports />} />
          <Route path="members" element={admin ? <Members demo={Boolean(demo)} />
            : <Header title="Members" description="Only business admins can manage members." />} />
          <Route path="members/:memberId" element={admin ? <MemberActivity />
            : <Header title="Members" description="Only business admins can manage members." />} />
          <Route path="*" element={<Header title="Page not found"
            actions={<Link className="button" to={prefix}>Back to overview</Link>} />} />
        </Routes>
      </main>
    </div>
  </WorkspaceScope.Provider>
}

function Members({ demo }: { demo: boolean }) {
  const roster = useResource<{ members: Member[]; invitations: Invitation[] }>('/members')
  const saveForBusiness = useSave()
  const action = useAction()
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [demoStatus, setDemoStatus] = useState('')
  const copy = useAction()

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    setLink('')
    setCopied(false)
    setDemoStatus('')
    void action.run(async () => {
      const { token } = await saveForBusiness<{ token: string }>('/invitations', 'POST', fields)
      if (demo) setDemoStatus('Sample invitation created.')
      else setLink(window.location.origin + '/invite#' + token)
      roster.reload()
      form.reset()
    })
  }

  function revoke(id: number) {
    setDemoStatus('')
    void action.run(async () => {
      await saveForBusiness('/invitations/' + id, 'DELETE')
      setLink('')
      setCopied(false)
      roster.reload()
    })
  }

  function acceptSample(id: number) {
    setDemoStatus('')
    void action.run(async () => {
      await saveForBusiness('/invitations/' + id + '/accept', 'POST')
      setDemoStatus('Sample invitation accepted.')
      roster.reload()
    })
  }

  return <>
    <Header title="Members" />
    <div className="two-columns">
      <div>
        <Panel title="Current members">
          <Feedback error={roster.error} loading={!roster.data} />
          {roster.data && <ul className="member-list">
            {roster.data.members.map((member) => <li key={member.id}>
              <WorkspaceLink className="table-link" to={'/members/' + member.id}>{member.email}</WorkspaceLink>
              <Badge tone={member.role === 'admin' ? 'green' : 'neutral'}><span className="capitalize">{member.role}</span></Badge>
            </li>)}
          </ul>}
        </Panel>
        <Panel title="Pending invitations">
          {roster.data && (roster.data.invitations.length ? <ul className="member-list">
            {roster.data.invitations.map((invitation) => <li key={invitation.id}>
              <div><strong>{invitation.email}</strong><p className="form-hint">
                <span className="capitalize">{invitation.role}</span> · Expires {date(invitation.expires_at)}
              </p></div>
              <div className="actions">
                {demo && <button className="button secondary" type="button" disabled={action.busy}
                  aria-label={'Accept sample invitation for ' + invitation.email}
                  onClick={() => acceptSample(invitation.id)}>Accept sample invite</button>}
                <button className="button secondary danger" type="button" disabled={action.busy}
                  aria-label={'Revoke invitation for ' + invitation.email} onClick={() => revoke(invitation.id)}>Revoke</button>
              </div>
            </li>)}
          </ul> : <Feedback empty="No pending invitations." />)}
        </Panel>
      </div>
      <Panel title="Invite a member">
        <div className="panel-body">
          <form className="business-form" onSubmit={invite}>
            <Field label="Email"><input name="email" type="email" required maxLength={254} /></Field>
            <Field label="Role"><select name="role" defaultValue="user">
              <option value="user">User</option><option value="admin">Admin</option>
            </select></Field>
            <p className="form-hint">Both roles can manage inventory, clients, and invoices. Admins can also manage invitations.</p>
            {demo && <p className="form-hint">Use a sample email to try creating and accepting an invitation in this tab.</p>}
            <Feedback error={action.error} />
            <button type="submit" className="button" disabled={action.busy}>Create invitation</button>
            {demoStatus && <p className="form-hint" role="status">{demoStatus}</p>}
          </form>
          {link && <div className="invitation-result">
            <p>Share this one-time link with the invitee. It expires in 7 days.</p>
            <Field label="Invitation link"><input value={link} readOnly onFocus={(event) => event.currentTarget.select()} /></Field>
            <button type="button" className="button secondary" disabled={copy.busy} onClick={() => void copy.run(async () => {
              await navigator.clipboard.writeText(link)
              setCopied(true)
            })}>Copy link</button>
            {copied && <p className="form-hint" role="status">Link copied.</p>}
            {copy.error && <Feedback error="Select the invitation link to copy it manually." />}
          </div>}
        </div>
      </Panel>
    </div>
  </>
}
