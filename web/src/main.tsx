import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AccountArea } from './accounts'
import { DemoArea } from './demo/page'
import { Landing } from './landing'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
const demoOnly = import.meta.env.MODE === 'demo'

createRoot(root).render(<BrowserRouter>
  <Routes>
    <Route path="demo/*" element={<DemoArea demoOnly={demoOnly} />} />
    <Route path="*" element={demoOnly ? <Landing demoOnly /> : <AccountArea />} />
  </Routes>
</BrowserRouter>)
