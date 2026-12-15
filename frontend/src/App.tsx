import { Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { RequireLogin } from './components/RequireLogin'
import { ConsolePage } from './pages/ConsolePage'
import { EditPage } from './pages/EditPage'
import { FilesPage } from './pages/FilesPage'
import { GuestPage } from './pages/GuestPage'
import { LoginPage } from './pages/LoginPage'
import { PlayersPage } from './pages/PlayersPage'
import { StatusPage } from './pages/StatusPage'

export function App() {
  return (
    <Routes>
      {/* Outside the layout: the guest page asks for no session. */}
      <Route path="/guest" element={<GuestPage />} />
      <Route element={<Layout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireLogin />}>
          <Route path="/" element={<StatusPage />} />
          <Route path="/console" element={<ConsolePage />} />
          <Route path="/players" element={<PlayersPage />} />
          <Route path="/files" element={<FilesPage />} />
          <Route path="/edit" element={<EditPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
