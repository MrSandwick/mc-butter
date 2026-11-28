import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fakeApi, json, renderApp, TOKEN } from './render'

const loggedOut = () => json({ logged_in: false, csrf: '' })

describe('sign in', () => {
  it('shows the login page without a session, then the status page', async () => {
    const calls = fakeApi({
      'GET /api/session': loggedOut,
      'POST /api/login': () => json({ csrf: TOKEN }),
      'POST /api/logout': () => json({ message: 'Logged out.' }),
    })
    const { user } = renderApp('/files')

    await user.type(await screen.findByLabelText('Password'), 'a-test-password')
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByText('Online')).toBeInTheDocument()
    const login = calls.find((call) => call.path === '/api/login')!
    expect(login.body).toBe(JSON.stringify({ password: 'a-test-password' }))

    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
    expect(calls.find((call) => call.path === '/api/logout')!.headers.get('X-CSRF-Token')).toBe(TOKEN)
  })

  it('shows why a login failed', async () => {
    fakeApi({
      'GET /api/session': loggedOut,
      'POST /api/login': () => json({ detail: 'Wrong password.' }, 401),
    })
    const { user } = renderApp('/login')

    await user.type(await screen.findByLabelText('Password'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Wrong password.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('returns to the login page when the session ends', async () => {
    fakeApi({ 'GET /api/status': () => json({ detail: 'Log in first.' }, 401) })
    renderApp('/')
    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
  })

  it('writes nothing to web storage or readable cookies', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem')
    fakeApi({
      'GET /api/session': loggedOut,
      'POST /api/login': () => json({ csrf: TOKEN }),
    })
    const { user } = renderApp('/login')

    await user.type(await screen.findByLabelText('Password'), 'a-test-password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByText('Online')

    expect(write).not.toHaveBeenCalled()
    expect(window.localStorage).toHaveLength(0)
    expect(window.sessionStorage).toHaveLength(0)
    expect(document.cookie).toBe('')
  })

  it('says when the panel cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down')
    })
    renderApp('/')
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the panel.')
  })
})
