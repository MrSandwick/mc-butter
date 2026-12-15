import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { App } from '../App'
import { createQueryClient } from '../auth/session'

export const TOKEN = 'test-token'

export interface Call {
  method: string
  path: string
  query: URLSearchParams
  headers: Headers
  body: BodyInit | null | undefined
}

type Reply = Response | (() => Response)

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const STATUS = {
  desired: 1,
  ready: 1,
  pods: [{ name: 'minecraft-abc', phase: 'Running', ready: true, restarts: 0 }],
}

/** Replace fetch with canned replies, keyed like "GET /api/status". */
export const ONE_SERVER = {
  servers: [{ name: 'minecraft', label: 'Minecraft', type: 'paper' }],
}

export function fakeApi(routes: Record<string, Reply> = {}) {
  const calls: Call[] = []
  const all: Record<string, Reply> = {
    'GET /api/session': () => json({ logged_in: true, csrf: TOKEN }),
    'GET /api/status': () => json(STATUS),
    'GET /api/servers': () => json(ONE_SERVER),
    ...routes,
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://panel.test')
    const method = init.method ?? 'GET'
    const key = `${method} ${url.pathname}`
    calls.push({
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: new Headers(init.headers),
      body: init.body,
    })
    const reply = all[key]
    if (!reply) return json({ detail: `No fake reply for ${key}` }, 404)
    return typeof reply === 'function' ? reply() : reply.clone()
  })
  return calls
}

export function renderApp(url = '/') {
  const user = userEvent.setup()
  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user, ...view }
}
