import { fireEvent, screen, within } from '@testing-library/react'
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
    expect(on).toHaveTextContent(HOSTILE)
    expect(container.querySelector('img')).toBeNull()

    expect(calls.map((call) => [call.method, call.path])).toEqual([['GET', '/api/public/servers']])
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('keeps a long mod list in its own window, with a search', async () => {
    const mods = Array.from({ length: 150 }, (_, i) => ({ name: `Mod ${i}`, version: '1.0' }))
    fakeApi({
      'GET /api/public/servers': () => json({ servers: [{ ...DATA.servers[1], mods }] }),
    })
    const { user } = renderApp('/guest')

    const open = await screen.findByRole('button', { name: 'See all 150 mods' })
    expect(screen.queryByText('Mod 7')).not.toBeInTheDocument()
    await user.click(open)

    const window = screen.getByRole('dialog', { name: 'Mods on Modded' })
    expect(within(window).getAllByRole('listitem')).toHaveLength(150)
    await user.type(within(window).getByLabelText('Search mods'), 'mod 149')
    expect(within(window).getAllByRole('listitem')).toHaveLength(1)
    expect(window).toHaveTextContent('1 of 150 shown')
    await user.type(within(window).getByLabelText('Search mods'), 'zzz')
    expect(window).toHaveTextContent('No mod has that name.')

    await user.click(within(window).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('reacts when the decorative blocks are clicked', async () => {
    fakeApi({ 'GET /api/public/servers': () => json(DATA) })
    const { container } = renderApp('/guest')
    await screen.findByRole('article', { name: 'Modded' })

    const block = (kind: string) => container.querySelector(`[data-kind="${kind}"]`) as Element
    expect(block('bench').closest('svg')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(block('bench'))
    expect(container.querySelector('[data-crafting]')).not.toBeNull()

    // The first grass block has another on top of it; an open one grows one flower.
    const open = [...container.querySelectorAll('[data-kind="grass"]')]
    for (const grass of [...open, ...open]) fireEvent.click(grass)
    const flowers = container.querySelectorAll('[data-flower]').length
    expect(flowers).toBeGreaterThan(0)
    expect(flowers).toBeLessThan(open.length)
  })

  it('says when the list cannot be loaded', async () => {
    fakeApi({ 'GET /api/public/servers': () => json({ detail: 'x' }, 500) })
    renderApp('/guest')
    expect(await screen.findByRole('status')).toHaveTextContent('Cannot load the server list')
  })
})
