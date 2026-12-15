import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { api } from '../api/client'
import { useSession } from './session'

/**
 * Which server the pages are about. The choice lives in the URL (?server=name), not
 * in web storage, so a reload or a second tab never changes server unnoticed.
 */
export function useSelection() {
  const loggedIn = useSession().data?.logged_in === true
  const list = useQuery({
    queryKey: ['servers'],
    queryFn: api.servers,
    enabled: loggedIn,
    staleTime: Infinity,
  })
  const servers = list.data?.servers ?? []
  const wanted = new URLSearchParams(useLocation().search).get('server')
  const found = servers.find((server) => server.name === wanted)
  const current = found ?? servers[0]

  /** A page address that keeps the given server. The first one needs no parameter. */
  const urlFor = (url: string, name: string | undefined) => {
    if (!name || name === servers[0]?.name) return url
    return `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ server: name })}`
  }

  return {
    list,
    servers,
    current,
    /** What API calls send: nothing when there is only one server. */
    server: servers.length > 1 ? (current?.name ?? '') : '',
    /** The URL names a server that does not exist. */
    unknown: Boolean(list.data && wanted !== null && !found),
    urlFor,
    to: (url: string) => urlFor(url, current?.name),
  }
}
