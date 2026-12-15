import type {
  FileContent,
  Listing,
  Message,
  PlayerAction,
  Players,
  PublicServer,
  ServerInfo,
  ServerStatus,
  Session,
} from './types'

// Held in memory only. A reload fetches it again from /api/session.
let csrfToken = ''

export function setCsrfToken(token: string) {
  csrfToken = token
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function errorDetail(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
      return body.detail
    }
  } catch {
    // Not JSON, for example a proxy error page.
  }
  return `Request failed (${response.status}).`
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.method === 'POST' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'Cannot reach the panel.')
  }
  if (!response.ok) throw new ApiError(response.status, await errorDetail(response))
  return response
}

async function get<T>(path: string): Promise<T> {
  return (await request(path)).json() as Promise<T>
}

async function post<T = Message>(path: string, body?: object): Promise<T> {
  const init: RequestInit = { method: 'POST' }
  if (body instanceof FormData) {
    init.body = body // the browser sets the multipart Content-Type
  } else if (body) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  return (await request(path, init)).json() as Promise<T>
}

/**
 * Add the query. `server` is '' when there is only one server, and is then left out.
 * Every call about a server takes it as its first argument, so none can be forgotten.
 */
function query(url: string, server: string, params: Record<string, string> = {}): string {
  const search = new URLSearchParams(params)
  if (server) search.set('server', server)
  return search.size ? `${url}?${search}` : url
}

export const downloadUrl = (server: string, path: string) =>
  `/api${query('/files/download', server, { path })}`

export const api = {
  session: () => get<Session>('/session'),
  login: (password: string) => post<{ csrf: string }>('/login', { password }),
  logout: () => post('/logout'),
  servers: () => get<{ servers: ServerInfo[] }>('/servers'),
  publicServers: () => get<{ servers: PublicServer[] }>('/public/servers'),
  status: (server: string) => get<ServerStatus>(query('/status', server)),
  restart: (server: string) => post(query('/restart', server)),
  logs: async (server: string) => (await request(query('/logs', server))).text(),
  command: (server: string, command: string) =>
    post<{ output: string }>(query('/console', server), { command }),
  players: (server: string) => get<Players>(query('/players', server)),
  playerAction: (server: string, action: PlayerAction, name: string) =>
    post(query('/players', server), { action, name }),
  files: (server: string, path: string) => get<Listing>(query('/files', server, { path })),
  fileContent: (server: string, path: string) =>
    get<FileContent>(query('/files/content', server, { path })),
  saveFile: (server: string, path: string, content: string) =>
    post(query('/files/content', server), { path, content }),
  upload: (server: string, path: string, file: File) => {
    const form = new FormData()
    form.set('path', path)
    form.set('upload', file)
    return post(query('/files/upload', server), form)
  },
  trash: (server: string, path: string) => post(query('/files/trash', server), { path }),
}
