import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fakeApi, json, renderApp, STATUS, type Call } from './render'

const TWO = () =>
  json({
    servers: [
      { name: 'minecraft', label: 'Survival', type: 'paper' },
      { name: 'minecraft-fabric', label: 'Modded', type: 'fabric' },
    ],
  })

const LISTING = {
  path: '',
  parent: null,
  entries: [{ name: 'a.txt', path: 'a.txt', is_dir: false, is_link: false, size: 1 }],
}

const routes = {
  'GET /api/servers': TWO,
  'GET /api/logs': () => new Response('log'),
  'GET /api/players': () => json({ online: 'none', error: null, whitelist: [], ops: [] }),
  'GET /api/files': () => json(LISTING),
  'GET /api/files/content': () => json({ path: 'a.txt', content: 'x' }),
  'POST /api/restart': () => json({ message: 'Restart requested.' }),
  'POST /api/files/trash': () => json({ message: 'Moved.' }),
  'POST /api/files/content': () => json({ message: 'Saved.' }),
}

/** Calls about one server: everything except the session and the server list. */
const serverCalls = (calls: Call[]) =>
  calls.filter((call) => !['/api/session', '/api/servers'].includes(call.path))

const sentTo = (calls: Call[]) =>
  new Set(serverCalls(calls).map((call) => call.query.get('server')))

describe('server switcher', () => {
  it('is hidden with a single server, and no server is sent', async () => {
    const calls = fakeApi()
    renderApp('/')
    await screen.findByText('minecraft-abc')
    expect(screen.queryByLabelText('Server')).not.toBeInTheDocument()
    expect(sentTo(calls)).toEqual(new Set([null]))
  })

  it('switches, clears what was cached and returns to the status page', async () => {
    const calls = fakeApi(routes)
    const { user } = renderApp('/players')
    await screen.findByText('none')
    expect(sentTo(calls)).toEqual(new Set(['minecraft']))

    calls.length = 0
    await user.selectOptions(screen.getByLabelText('Server'), 'Modded')
    expect(await screen.findByRole('heading', { name: 'Server status' })).toBeInTheDocument()
    await screen.findByText('minecraft-abc')
    expect(sentTo(calls)).toEqual(new Set(['minecraft-fabric']))

    // Going back to the first server asks again instead of showing old data.
    calls.length = 0
    await user.selectOptions(screen.getByLabelText('Server'), 'Survival')
    await waitFor(() => expect(sentTo(calls)).toEqual(new Set(['minecraft'])))
  })

  it('does not carry a ticked restart confirmation to another server', async () => {
    fakeApi({ ...routes, 'GET /api/status': () => json(STATUS) })
    const { user } = renderApp('/')
    await user.click(await screen.findByRole('checkbox'))
    await user.selectOptions(screen.getByLabelText('Server'), 'Modded')
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked())
  })

  it('keeps the server in links, downloads, changes and after a reload of the URL', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const calls = fakeApi(routes)
    const { user } = renderApp('/files?server=minecraft-fabric')

    const file = (await screen.findByText('a.txt')).closest('tr')!
    expect(screen.getByLabelText('Server')).toHaveValue('minecraft-fabric')
    expect(within(file).getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      '/api/files/download?path=a.txt&server=minecraft-fabric',
    )
    for (const name of ['Status', 'Console', 'Players', 'Files']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toContain(
        'server=minecraft-fabric',
      )
    }
    await user.click(within(file).getByText('Delete'))
    await user.click(within(file).getByRole('button', { name: 'Move to trash' }))
    await screen.findByText('Moved.')

    await user.click(screen.getByRole('link', { name: 'Edit' }))
    await screen.findByLabelText('File content')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved.')
    expect(screen.getByLabelText('Server')).toHaveValue('minecraft-fabric')

    expect(sentTo(calls)).toEqual(new Set(['minecraft-fabric']))
    expect(write).not.toHaveBeenCalled()
  })

  it('goes to the first server when the URL names an unknown one', async () => {
    const calls = fakeApi(routes)
    renderApp('/console?server=nope')
    await screen.findByText('minecraft-abc')
    expect(sentTo(calls)).toEqual(new Set(['minecraft']))
  })
})
