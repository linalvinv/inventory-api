import { useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { WorkspaceScope } from '../api'
import { BusinessAccess, Businesses, BusinessWorkspace } from '../businesses'
import { demoUser } from './data'
import { createDemoTransport } from './store'

const noSession = () => {}

export function DemoArea() {
  const navigate = useNavigate()
  const [demo, setDemo] = useState(() => ({ transport: createDemoTransport(), version: 0 }))

  function reset() {
    setDemo(({ version }) => ({ transport: createDemoTransport(), version: version + 1 }))
    navigate('/demo/organizations/1', { replace: true })
  }

  return <WorkspaceScope.Provider key={demo.version} value={{ prefix: '', onExpired: noSession, transport: demo.transport }}>
    <Routes>
      <Route index element={<Navigate to="/demo/organizations/1" replace />} />
      <Route element={<BusinessAccess user={demoUser} demo={{ reset }} />}>
        <Route path="businesses" element={<Businesses />} />
        <Route path="organizations/:organizationId/*" element={<BusinessWorkspace />} />
      </Route>
      <Route path="*" element={<Navigate to="/demo/organizations/1" replace />} />
    </Routes>
  </WorkspaceScope.Provider>
}
