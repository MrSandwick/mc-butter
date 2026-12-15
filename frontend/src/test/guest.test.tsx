import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeApi, json, renderApp } from './render'

const HOSTILE = '<img src=x onerror=alert(1)>'

const DATA = {
  servers: [
    {
      name: 'Survival',
      type: 'paper',
      address: 'mc.example.com',
      modded: false,
      mods: [],
      online: false,
      version: null,
      motd: null,
      players: null,
    },
    {
      name: 'Modded',
      type: 'fabric',
      address: 'mc.example.com:25566',
      modded: true,
      mods: [{ name: 'Lithium', version: '0.14.3' }],
      online: true,
      version: '1.21.4',
      motd: HOSTILE,
      players: { online: 1, max: 10, names: ['Alex'] },
    },
  ],
}

describe('guest page', () => {
  it('shows every server without asking for a session', async () => {
    const calls = fakeApi({ 'GET /api/public/servers': () => json(DATA) })
    const { container } = renderApp('/guest')

    const off = await screen.findByRole('article', { name: 'Survival' })
    expect(off).toHaveTextContent('Offline')
    expect(off).toHaveTextContent('No mods')
    const on = screen.getByRole('article', { name: 'Modded' })
    for (const text of ['Online', 'Fabric', '1.21.4', '1 / 10', 'Alex', 'mc.example.com:25566']) {
      expect(on).toHaveTextContent(text)
    }
    expect(within(on).getByText('Lithium')).toBeInTheDocument()
    expect(on).toHaveTextContent(HOSTILE)
    expect(container.querySelector('img')).toBeNull()

    expect(calls.map((call) => [call.method, call.path])).toEqual([['GET', '/api/public/servers']])
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('says when the list cannot be loaded', async () => {
    fakeApi({ 'GET /api/public/servers': () => json({ detail: 'x' }, 500) })
    renderApp('/guest')
    expect(await screen.findByRole('status')).toHaveTextContent('Cannot load the server list')
  })
})
