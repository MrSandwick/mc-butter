import { NavLink, Outlet } from 'react-router'
import { useLogout, useSession } from '../auth/session'
import { FlashProvider, useFlash } from './flash'
import { Button } from './ui'

const PAGES = [
  ['/', 'Status'],
  ['/console', 'Console'],
  ['/players', 'Players'],
  ['/files', 'Files'],
] as const

function Nav() {
  const logout = useLogout()
  const flash = useFlash()
  return (
    <nav className="flex flex-wrap items-center gap-4 border-b border-line px-4 py-3">
      <strong>MC Panel</strong>
      {PAGES.map(([to, label]) => (
        <NavLink key={to} to={to} className="aria-[current=page]:font-bold">
          {label}
        </NavLink>
      ))}
      <Button
        variant="quiet"
        className="ml-auto"
        disabled={logout.isPending}
        onClick={() => logout.mutate(undefined, { onError: (error) => flash(error.message) })}
      >
        Log out
      </Button>
    </nav>
  )
}

export function Layout() {
  const loggedIn = useSession().data?.logged_in
  return (
    <FlashProvider nav={loggedIn ? <Nav /> : null}>
      <Outlet />
    </FlashProvider>
  )
}
