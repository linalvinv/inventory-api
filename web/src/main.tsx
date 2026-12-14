import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AccountArea } from './accounts'
import { DemoArea } from './demo/page'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
createRoot(root).render(<BrowserRouter>
  <Routes>
    <Route path="demo/*" element={<DemoArea />} />
    <Route path="*" element={<AccountArea />} />
  </Routes>
</BrowserRouter>)
