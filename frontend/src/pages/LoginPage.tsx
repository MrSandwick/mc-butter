import { useState } from 'react'
import { Navigate } from 'react-router'
import { useLogin, useSession } from '../auth/session'
import { useFlash } from '../components/flash'
import { Button, field, row } from '../components/ui'

export function LoginPage() {
  const session = useSession()
  const login = useLogin()
  const flash = useFlash()
  const [password, setPassword] = useState('')

  if (session.data?.logged_in) return <Navigate to="/" replace />

  return (
    <>
      <h1>MC Panel</h1>
      <form
        className={row}
        onSubmit={(event) => {
          event.preventDefault()
          flash('')
          login.mutate(password, {
            onError: (error) => {
              setPassword('')
              flash(error.message)
            },
          })
        }}
      >
        <input
          type="password"
          className={field}
          placeholder="Password"
          aria-label="Password"
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button disabled={login.isPending}>Log in</Button>
      </form>
    </>
  )
}
