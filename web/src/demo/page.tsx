import { useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { WorkspaceScope } from '../api'
import { BusinessAccess, Businesses, BusinessWorkspace } from '../businesses'
import { demoOverviewPath, demoUser } from './data'
import { createDemoTransport } from './store'

const noSession = () => {}

export function DemoArea({ demoOnly }: { demoOnly: boolean }) {
  const navigate = useNavigate()
  const [demo, setDemo] = useState(() => ({ transport: createDemoTransport(), version: 0 }))

  function reset() {
    setDemo(({ version }) => ({ transport: createDemoTransport(), version: version + 1 }))
    navigate(demoOverviewPath, { replace: true })
  }

  return <WorkspaceScope.Provider key={demo.version} value={{ prefix: '', onExpired: noSession, transport: demo.transport }}>
    <Routes>
      <Route index element={<Navigate to={demoOverviewPath} replace />} />
      <Route element={<BusinessAccess user={demoUser} demo={{ reset, demoOnly }} />}>
        <Route path="businesses" element={<Businesses />} />
        <Route path="organizations/:organizationId/*" element={<BusinessWorkspace />} />
      </Route>
      <Route path="*" element={<Navigate to={demoOverviewPath} replace />} />
    </Routes>
  </WorkspaceScope.Provider>
}
