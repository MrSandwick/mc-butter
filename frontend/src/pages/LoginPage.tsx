import { useState } from 'react'
import { Navigate } from 'react-router'
import { useLogin, useSession } from '../auth/session'
import { useFlash } from '../components/flash'
import { Logo } from '../components/icons'
import { Button, card, field } from '../components/ui'

export function LoginPage() {
  const session = useSession()
  const login = useLogin()
  const flash = useFlash()
  const [password, setPassword] = useState('')

  if (session.data?.logged_in) return <Navigate to="/" replace />

  return (
    <div className={`${card} mx-auto mt-[12vh] max-w-sm border-t-4 border-t-accent p-8`}>
      <div className="mb-6 flex flex-col items-center text-center">
        <Logo className="mb-3 size-24" />
        <h1 className="text-2xl font-semibold tracking-tight">MC Butter</h1>
        <p className="mt-1 text-sm text-muted">Sign in to manage your server</p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          flash('')
          login.mutate(password, {
            onError: (error) => {
              setPassword('')
              flash(error.message, 'error')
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
    </div>
  )
}
