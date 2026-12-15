import { Fragment } from 'react'
import { Navigate, Outlet } from 'react-router'
import { useSelection } from '../auth/servers'
import { useSession } from '../auth/session'
import { Button, Loading } from './ui'

function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="py-12 text-center">
      <p className="mb-4" role="alert">
        {message}
      </p>
      <Button onClick={retry}>Try again</Button>
    </div>
  )
}

/** Pages wait until it is known which server they are about. */
function SelectedServer() {
  const { list, server, unknown } = useSelection()
  if (unknown) return <Navigate to="/" replace />
  if (list.data) {
    // A fresh page for each server: a ticked confirmation or typed text must not carry over.
    return (
      <Fragment key={server}>
        <Outlet />
      </Fragment>
    )
  }
  if (list.isError) return <Failed message={list.error.message} retry={() => list.refetch()} />
  return <Loading />
}

/** Convenience only: the API checks the session itself on every request. */
export function RequireLogin() {
  const session = useSession()
  if (session.data) {
    return session.data.logged_in ? <SelectedServer /> : <Navigate to="/login" replace />
  }
  if (session.isError) {
    return <Failed message={session.error.message} retry={() => session.refetch()} />
  }
  return <Loading />
}
