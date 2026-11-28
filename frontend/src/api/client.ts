import type {
  FileContent,
  Listing,
  Message,
  PlayerAction,
  Players,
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

const withPath = (url: string, path: string) => `${url}?${new URLSearchParams({ path })}`

export const downloadUrl = (path: string) => `/api${withPath('/files/download', path)}`

export const api = {
  session: () => get<Session>('/session'),
  login: (password: string) => post<{ csrf: string }>('/login', { password }),
  logout: () => post('/logout'),
  status: () => get<ServerStatus>('/status'),
  restart: () => post('/restart'),
  logs: async () => (await request('/logs')).text(),
  command: (command: string) => post<{ output: string }>('/console', { command }),
  players: () => get<Players>('/players'),
  playerAction: (action: PlayerAction, name: string) => post('/players', { action, name }),
  files: (path: string) => get<Listing>(withPath('/files', path)),
  fileContent: (path: string) => get<FileContent>(withPath('/files/content', path)),
  saveFile: (path: string, content: string) => post('/files/content', { path, content }),
  upload: (path: string, file: File) => {
    const form = new FormData()
    form.set('path', path)
    form.set('upload', file)
    return post('/files/upload', form)
  },
  trash: (path: string) => post('/files/trash', { path }),
}
