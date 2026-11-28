import {
  MutationCache,
  QueryCache,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { api, ApiError, setCsrfToken } from '../api/client'
import type { Session } from '../api/types'

const SESSION_KEY = ['session']
const LOGGED_OUT: Session = { logged_in: false, csrf: '' }

/** Forget the token and every cached reply from the server. */
export function signOut(client: QueryClient) {
  setCsrfToken('')
  client.setQueryData(SESSION_KEY, LOGGED_OUT)
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] })
}

export function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (!(error instanceof ApiError)) return
    // Any 401 means the session ended, whichever page asked.
    if (error.status === 401) signOut(client)
    // The token is out of date, for example after a new login in another tab.
    // Fetch the current one so that trying again works.
    if (error.status === 403) void client.invalidateQueries({ queryKey: SESSION_KEY })
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      // 'always': the panel is often reached through an SSH tunnel with no internet.
      queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  })
  return client
}

export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      const session = await api.session()
      setCsrfToken(session.csrf)
      return session
    },
    staleTime: Infinity,
  })
}

export function useLogin() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: api.login,
    gcTime: 0, // do not keep the password around
    onSuccess: async ({ csrf }) => {
      await client.cancelQueries({ queryKey: SESSION_KEY })
      setCsrfToken(csrf)
      client.setQueryData<Session>(SESSION_KEY, { logged_in: true, csrf })
    },
  })
}

export function useLogout() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: api.logout,
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: SESSION_KEY })
      signOut(client)
    },
  })
}
