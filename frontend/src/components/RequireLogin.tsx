import { Navigate, Outlet } from 'react-router'
import { useSession } from '../auth/session'
import { Button } from './ui'

/** Convenience only: the API checks the session itself on every request. */
export function RequireLogin() {
  const session = useSession()
  if (session.data) {
    return session.data.logged_in ? <Outlet /> : <Navigate to="/login" replace />
  }
  if (session.isError) {
    return (
      <>
        <p role="alert">{session.error.message}</p>
        <Button onClick={() => session.refetch()}>Try again</Button>
      </>
    )
  }
  return <p>Loading…</p>
}
