import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeApi, json, renderApp, TOKEN, type Call } from './render'

const HOSTILE = '</textarea></pre><script>alert(1)</script><img src=x onerror=alert(1)>'

const posted = (calls: Call[], path: string) =>
  calls.filter((call) => call.method === 'POST' && call.path === path)

function expectNoInjectedMarkup(container: HTMLElement) {
  expect(container.querySelector('script, img')).toBeNull()
}

describe('status', () => {
  it('restarts only after confirmation, with the CSRF token', async () => {
    const calls = fakeApi({
      'POST /api/restart': () => json({ message: 'World saved. Restart requested.' }),
    })
    const { user } = renderApp('/')
    await screen.findByText('minecraft-abc')
    const button = screen.getByRole('button', { name: 'Restart server' })

    await user.click(button)
    expect(posted(calls, '/api/restart')).toHaveLength(0)

    await user.click(screen.getByRole('checkbox'))
    await user.click(button)

    expect(await screen.findByRole('status')).toHaveTextContent('Restart requested.')
    expect(posted(calls, '/api/restart')[0]!.headers.get('X-CSRF-Token')).toBe(TOKEN)
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('shows a Kubernetes failure', async () => {
    fakeApi({
      'GET /api/status': () => json({ detail: 'Cannot read status from Kubernetes.' }, 502),
    })
    renderApp('/')
    expect(await screen.findByRole('status')).toHaveTextContent('Cannot read status')
  })
})

describe('console', () => {
  it('keeps logs and command output as text', async () => {
    const calls = fakeApi({
      'GET /api/logs': () => new Response(`[Server] ${HOSTILE}`),
      'POST /api/console': () => json({ output: `> list\n${HOSTILE}` }),
    })
    const { user, container } = renderApp('/console')

    await waitFor(() =>
      expect(screen.getByLabelText('Server log').textContent).toBe(`[Server] ${HOSTILE}`),
    )
    await user.type(screen.getByLabelText('Command'), 'list')
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect((await screen.findByLabelText('Command output')).textContent).toBe(`> list\n${HOSTILE}`)
    expect(posted(calls, '/api/console')[0]!.body).toBe(JSON.stringify({ command: 'list' }))
    expect(screen.getByLabelText('Command')).toHaveValue('')
    expectNoInjectedMarkup(container)
  })
})

describe('players', () => {
  const players = () => json({ online: 'There are 0 players', error: null, whitelist: ['Steve'], ops: [] })

  it('lists names and applies an action', async () => {
    const calls = fakeApi({
      'GET /api/players': players,
      'POST /api/players': () => json({ message: 'Made Alex a server operator' }),
    })
    const { user } = renderApp('/players')
    expect(await screen.findByText('Steve')).toBeInTheDocument()
    expect(screen.getByText('None found')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Player name'), 'Alex')
    await user.selectOptions(screen.getByLabelText('Action'), 'op')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(await screen.findByText('Made Alex a server operator')).toBeInTheDocument()
    expect(posted(calls, '/api/players')[0]!.body).toBe(JSON.stringify({ action: 'op', name: 'Alex' }))
  })

  it('does not send an invalid name', async () => {
    const calls = fakeApi({ 'GET /api/players': players })
    const { user } = renderApp('/players')
    await screen.findByText('Steve')

    await user.type(screen.getByLabelText('Player name'), 'a b; stop')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(posted(calls, '/api/players')).toHaveLength(0)
  })
})

const LISTING = {
  path: 'my mods',
  parent: '',
  entries: [
    { name: 'sub', path: 'my mods/sub', is_dir: true, is_link: false, size: 4096 },
    { name: 'a&b #1.txt', path: 'my mods/a&b #1.txt', is_dir: false, is_link: true, size: 12 },
  ],
}

describe('files', () => {
  it('lists a folder with safely encoded links', async () => {
    const calls = fakeApi({ 'GET /api/files': () => json(LISTING) })
    renderApp('/files?path=my+mods')

    const file = (await screen.findByText(/a&b #1\.txt/)).closest('tr')!
    expect(file).toHaveTextContent('(link)')
    expect(within(file).getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      '/api/files/download?path=my+mods%2Fa%26b+%231.txt',
    )
    expect(screen.getByRole('link', { name: '..' })).toHaveAttribute('href', '/files')
    expect(screen.getByRole('link', { name: 'sub/' })).toHaveAttribute(
      'href',
      '/files?path=my+mods%2Fsub',
    )
    expect(calls.find((call) => call.path === '/api/files')!.query.get('path')).toBe('my mods')
  })

  it('moves an item to the trash', async () => {
    const calls = fakeApi({
      'GET /api/files': () => json(LISTING),
      'POST /api/files/trash': () => json({ message: 'Moved to .panel-trash.' }),
    })
    const { user } = renderApp('/files?path=my+mods')
    const file = (await screen.findByText(/a&b #1\.txt/)).closest('tr')!

    await user.click(within(file).getByText('Delete'))
    await user.click(within(file).getByRole('button', { name: 'Move to trash' }))

    expect(await screen.findByText('Moved to .panel-trash.')).toBeInTheDocument()
    expect(posted(calls, '/api/files/trash')[0]!.body).toBe(
      JSON.stringify({ path: 'my mods/a&b #1.txt' }),
    )
  })

  it('uploads to the open folder', async () => {
    const calls = fakeApi({
      'GET /api/files': () => json(LISTING),
      'POST /api/files/upload': () => json({ message: 'Uploaded.' }),
    })
    const { user } = renderApp('/files?path=my+mods')
    const input = await screen.findByLabelText('File to upload')

    await user.upload(input, new File(['abc'], 'mod.jar'))
    // jsdom does not count an uploaded file as satisfying `required`.
    fireEvent.submit(input.closest('form')!)

    expect(await screen.findByText('Uploaded.')).toBeInTheDocument()
    const call = posted(calls, '/api/files/upload')[0]!
    const form = call.body as FormData
    expect(form.get('path')).toBe('my mods')
    expect((form.get('upload') as File).name).toBe('mod.jar')
    expect(call.headers.get('X-CSRF-Token')).toBe(TOKEN)
    expect(call.headers.has('Content-Type')).toBe(false)
  })

  it('goes back to the top when a folder cannot be opened', async () => {
    let first = true
    const calls = fakeApi({
      'GET /api/files': () => {
        if (!first) return json({ path: '', parent: null, entries: [] })
        first = false
        return json({ detail: 'Folder not found' }, 400)
      },
    })
    renderApp('/files?path=gone')

    expect(await screen.findByRole('status')).toHaveTextContent('Folder not found')
    expect(await screen.findByLabelText('File to upload')).toBeInTheDocument()
    expect(calls.at(-1)!.query.get('path')).toBe('')
  })
})

describe('editor', () => {
  const content = () => json({ path: 'config/a.txt', content: HOSTILE })

  it('shows file contents as text and saves them', async () => {
    const calls = fakeApi({
      'GET /api/files/content': content,
      'POST /api/files/content': () => json({ message: 'Saved.' }),
      'GET /api/files': () => json({ path: 'config', parent: '', entries: [] }),
    })
    const { user, container } = renderApp('/edit?path=config%2Fa.txt')

    const editor = await screen.findByLabelText('File content')
    expect(editor).toHaveValue(HOSTILE)
    expectNoInjectedMarkup(container)

    await user.clear(editor)
    await user.type(editor, 'new')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(posted(calls, '/api/files/content')[0]!.body).toBe(
      JSON.stringify({ path: 'config/a.txt', content: 'new' }),
    )
    expect(calls.at(-1)!.query.get('path')).toBe('config')
  })

  it('keeps the edits and fetches the new token when the old one is refused', async () => {
    let token = 'old-token'
    const calls = fakeApi({
      'GET /api/session': () => json({ logged_in: true, csrf: token }),
      'GET /api/files/content': content,
      'POST /api/files/content': () =>
        json({ detail: 'Your session changed. Try again.' }, 403),
    })
    const { user } = renderApp('/edit?path=config%2Fa.txt')
    const editor = await screen.findByLabelText('File content')
    await user.clear(editor)
    await user.type(editor, 'unsaved')

    token = 'new-token' // as after logging in again in another tab
    const save = screen.getByRole('button', { name: 'Save' })
    await user.click(save)
    await waitFor(() =>
      expect(calls.filter((call) => call.path === '/api/session')).toHaveLength(2),
    )
    await user.click(save)

    await waitFor(() => expect(posted(calls, '/api/files/content')).toHaveLength(2))
    expect(posted(calls, '/api/files/content')[1]!.headers.get('X-CSRF-Token')).toBe('new-token')
    expect(editor).toHaveValue('unsaved')
  })

  it('keeps the edits when saving fails', async () => {
    fakeApi({
      'GET /api/files/content': content,
      'POST /api/files/content': () => json({ detail: 'Folder not found' }, 400),
    })
    const { user } = renderApp('/edit?path=config%2Fa.txt')
    const editor = await screen.findByLabelText('File content')

    await user.clear(editor)
    await user.type(editor, 'unsaved')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Folder not found')
    expect(editor).toHaveValue('unsaved')
  })
})
