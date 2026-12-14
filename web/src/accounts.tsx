import { useCallback, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { save, useAction, useResource, WorkspaceScope } from './api'
import { BusinessAccess, Businesses, BusinessWorkspace, LegacyWorkspaceRoute } from './businesses'
import { Landing } from './landing'
import type { User } from './models'
import { Feedback, Field, PublicHeader } from './ui'

type Session = { user: User | null }

function AccountPage({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  return <>
    <PublicHeader home={signedIn ? '/businesses' : '/'}>
      {!signedIn && <Link className="button secondary" to="/demo">Try the demo</Link>}
    </PublicHeader>
    <main className="account-page">{children}</main>
  </>
}

function EmailForm({ register, returnTo, onSignIn }: {
  register: boolean
  returnTo: string
  onSignIn: (session: Session) => void
}) {
  const action = useAction()
  const navigate = useNavigate()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    void action.run(async () => {
      onSignIn(await save<Session>(register ? '/auth/register' : '/auth/login', 'POST', fields))
      navigate(returnTo, { replace: true })
    })
  }

  return <AccountPage>
    <section className="account-card">
      <h1>{register ? 'Create an account' : 'Sign in'}</h1>
      <form onSubmit={submit}>
        <Field label="Email"><input required type="email" name="email" autoComplete="email" maxLength={254} /></Field>
        <Field label="Password">
          <input required type="password" name="password" minLength={register ? 12 : 1} maxLength={128}
            autoComplete={register ? 'new-password' : 'current-password'}
            aria-describedby={register ? 'password-help' : undefined} />
        </Field>
        {register && <p id="password-help" className="form-hint">Use at least 12 characters.</p>}
        <Feedback error={action.error} />
        <button type="submit" className="button" disabled={action.busy}>{register ? 'Create account' : 'Sign in'}</button>
      </form>
      <p>{register ? 'Already have an account? ' : 'New to Inventory? '}
        <Link className="text-link" to={register ? '/login' : '/register'} state={{ returnTo }}>
          {register ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </section>
  </AccountPage>
}

function InvitePage({ user, signOut, checking }: { user: User | null; signOut: () => Promise<void>; checking: boolean }) {
  const { hash } = useLocation()
  const token = hash.slice(1)
  const invitePath = '/invite' + hash
  const navigate = useNavigate()
  const action = useAction()

  function accept() {
    void action.run(async () => {
      const { id } = await save<{ id: number }>('/invitations/accept', 'POST', { token })
      navigate('/organizations/' + id, { replace: true })
    })
  }

  return <AccountPage signedIn={Boolean(user)}>
    <section className="account-card">
      <h1>Business invitation</h1>
      {!/^[a-f0-9]{64}$/.test(token) ? <Feedback error="Open the full invitation link from your business admin." />
        : checking ? <Feedback loading />
        : user ? <>
          <p>Accept the invitation as <strong>{user.email}</strong>.</p>
          <div className="actions">
            <button type="button" className="button" disabled={action.busy} onClick={accept}>Accept invitation</button>
            <button type="button" className="button secondary" disabled={action.busy}
              onClick={() => void action.run(signOut)}>Switch account</button>
          </div>
          <Feedback error={action.error} />
        </> : <>
          <p>Use the email address your business admin invited.</p>
          <div className="actions">
            <Link className="button" to="/login" state={{ returnTo: invitePath }}>Sign in</Link>
            <Link className="button secondary" to="/register" state={{ returnTo: invitePath }}>Create an account</Link>
          </div>
        </>}
    </section>
  </AccountPage>
}

export function AccountArea() {
  const session = useResource<Session>('/auth/session')
  const [override, setSession] = useState<Session>()
  const user = (override ?? session.data)?.user ?? null
  const checking = !override && !session.data && !session.error
  const location = useLocation()
  const intendedPage: unknown = location.state?.returnTo
  const returnTo = typeof intendedPage === 'string' && /^\/(?![\/\\])/.test(intendedPage) && !intendedPage.includes('\\')
    ? intendedPage : '/businesses'

  const onExpired = useCallback(() => setSession({ user: null }), [])
  async function signOut(goHome = false) {
    const session = await save<Session>('/auth/logout', 'POST')
    if (goHome) window.location.replace('/')
    else setSession(session)
  }

  function protect() {
    if (checking) return <AccountPage><Feedback loading /></AccountPage>
    if (!user) {
      if (session.error && !override) return <AccountPage>
        <Feedback error={session.error} />
        <button type="button" className="button" onClick={session.reload}>Retry</button>
      </AccountPage>
      const returnTo = location.pathname + location.search + location.hash
      return <Navigate to="/login" replace state={{ returnTo }} />
    }
    return <WorkspaceScope.Provider value={{ prefix: '', onExpired }}>
      <BusinessAccess user={user} signOut={() => signOut(true)} />
    </WorkspaceScope.Provider>
  }

  return <Routes>
    <Route index element={user ? <Navigate to="/businesses" replace />
      : checking ? <main className="account-page"><Feedback loading /></main> : <Landing />} />
    <Route path="login" element={user ? <Navigate to={returnTo} replace />
      : checking ? <AccountPage><Feedback loading /></AccountPage>
      : <EmailForm key="login" register={false} returnTo={returnTo} onSignIn={setSession} />} />
    <Route path="register" element={user ? <Navigate to={returnTo} replace />
      : checking ? <AccountPage><Feedback loading /></AccountPage>
      : <EmailForm key="register" register returnTo={returnTo} onSignIn={setSession} />} />
    <Route path="invite" element={<InvitePage user={user} signOut={() => signOut()} checking={checking} />} />
    <Route element={protect()}>
      <Route path="businesses" element={<Businesses />} />
      <Route path="organizations/:organizationId/*" element={<BusinessWorkspace />} />
      {['inventory', 'clients', 'invoices', 'reports'].map((path) =>
        <Route key={path} path={path + '/*'} element={<LegacyWorkspaceRoute />} />)}
    </Route>
    <Route path="*" element={<AccountPage signedIn={Boolean(user)}>
      <section className="account-card"><h1>Page not found</h1>
        <Link to={user ? '/businesses' : '/'} className="button">{user ? 'Your businesses' : 'Back to home'}</Link>
      </section>
    </AccountPage>} />
  </Routes>
}
