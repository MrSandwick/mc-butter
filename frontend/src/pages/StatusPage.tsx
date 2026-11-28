import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { ServerStatus } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Button, cell, row, table } from '../components/ui'

function Status({ status }: { status: ServerStatus }) {
  const up = status.ready >= 1
  return (
    <>
      <p className={`m-0 text-3xl font-bold ${up ? 'text-accent' : 'text-danger'}`}>
        {up ? 'Online' : 'Not ready'}
      </p>
      <p>
        {status.ready} of {status.desired} replicas ready
      </p>
      <table className={table}>
        <thead>
          <tr>
            {['Pod', 'Phase', 'Ready', 'Restarts'].map((title) => (
              <th key={title} className={cell}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {status.pods.map((pod) => (
            <tr key={pod.name}>
              <td className={cell}>{pod.name}</td>
              <td className={cell}>{pod.phase}</td>
              <td className={cell}>{pod.ready ? 'yes' : 'no'}</td>
              <td className={cell}>{pod.restarts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function RestartForm() {
  const client = useQueryClient()
  const flash = useFlash()
  const [confirmed, setConfirmed] = useState(false)
  const restart = useMutation({
    mutationFn: api.restart,
    onSuccess: ({ message }) => {
      flash(message)
      return client.invalidateQueries({ queryKey: ['status'] })
    },
    onError: (error) => flash(error.message),
    onSettled: () => setConfirmed(false),
  })

  return (
    <form
      className={row}
      onSubmit={(event) => {
        event.preventDefault()
        flash('')
        restart.mutate()
      }}
    >
      <label>
        <input
          type="checkbox"
          required
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />{' '}
        I want to restart now
      </label>
      <Button variant="danger" disabled={restart.isPending}>
        Restart server
      </Button>
    </form>
  )
}

export function StatusPage() {
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, refetchInterval: 5000 })
  return (
    <>
      <h1>Server status</h1>
      {status.isError ? (
        <Notice>{status.error.message}</Notice>
      ) : status.data ? (
        <Status status={status.data} />
      ) : (
        <p>Loading…</p>
      )}
      <h2>Restart</h2>
      <p>Players are disconnected while the server restarts.</p>
      <RestartForm />
    </>
  )
}
