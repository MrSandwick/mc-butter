import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { createQueryClient } from './auth/session'
import './index.css'

const queryClient = createQueryClient()

// A one-off message must not come back when the page is reloaded.
// React Router keeps navigation state under `usr`.
window.history.replaceState({ ...window.history.state, usr: null }, '')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
