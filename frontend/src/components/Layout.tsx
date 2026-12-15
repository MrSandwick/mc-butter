import { useQueryClient } from '@tanstack/react-query'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { useLogout, useSession } from '../auth/session'
import { useSelection } from '../auth/servers'
import { FlashProvider, useFlash } from './flash'
import { Icon, Logo } from './icons'
import { Button, field } from './ui'

const PAGES = [
  { to: '/', label: 'Status', icon: 'status' },
  { to: '/console', label: 'Console', icon: 'console' },
  { to: '/players', label: 'Players', icon: 'players' },
  { to: '/files', label: 'Files', icon: 'files' },
] as const

/** Shown only when there is more than one server. */
function ServerSwitcher() {
  const { servers, current, urlFor } = useSelection()
  const client = useQueryClient()
  const navigate = useNavigate()
  if (servers.length < 2) return null
  return (
    <select
      className={`picker ${field} order-last w-full md:order-none md:mb-3`}
      aria-label="Server"
      value={current?.name}
      onChange={(event) => {
        // Nothing cached for one server may show up under another.
        client.removeQueries({
          predicate: ({ queryKey }) => queryKey[0] !== 'session' && queryKey[0] !== 'servers',
        })
        navigate(urlFor('/', event.target.value))
      }}
    >
      {servers.map(({ name, label }) => (
        <option key={name} value={name}>
          {label}
        </option>
      ))}
    </select>
  )
}

/** A sidebar on wide screens, a two-row top bar on narrow ones. */
function Nav() {
  const logout = useLogout()
  const flash = useFlash()
  const { to: keep } = useSelection()
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface p-3 md:sticky md:top-0 md:h-screen md:w-56 md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:border-r md:border-b-0 md:p-4">
      <div className="flex items-center gap-2.5 md:mb-4 md:px-2">
        <Logo />
        <strong className="text-base font-semibold tracking-tight">MC Butter</strong>
      </div>
      <ServerSwitcher />
      <div className="order-last grid w-full grid-cols-4 gap-1 md:order-none md:flex md:flex-col">
        {PAGES.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={keep(to)}
            className="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs font-medium text-muted transition-colors hover:bg-sunken hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-ink md:flex-row md:gap-2.5 md:px-3 md:text-sm"
          >
            <Icon name={icon} />
            {label}
          </NavLink>
        ))}
      </div>
      <Button
        variant="quiet"
        icon="logout"
        className="md:mt-auto"
        disabled={logout.isPending}
        onClick={() =>
          logout.mutate(undefined, { onError: (error) => flash(error.message, 'error') })
        }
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
