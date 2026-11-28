import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { PlayerAction } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Button, field, row } from '../components/ui'

const ACTIONS: Record<PlayerAction, string> = {
  'whitelist-add': 'Add to whitelist',
  'whitelist-remove': 'Remove from whitelist',
  op: 'Make operator',
  deop: 'Remove operator',
  kick: 'Kick',
}

function Names({ names }: { names: string[] }) {
  if (names.length === 0) return <p>None found</p>
  return (
    <ul className="list-disc pl-6">
      {names.map((name, index) => (
        <li key={`${index}-${name}`}>{name}</li>
      ))}
    </ul>
  )
}

function ActionForm() {
  const client = useQueryClient()
  const flash = useFlash()
  const [name, setName] = useState('')
  const [action, setAction] = useState<PlayerAction>('whitelist-add')
  const apply = useMutation({
    mutationFn: () => api.playerAction(action, name),
    onSuccess: ({ message }) => {
      flash(message)
      setName('')
      return client.invalidateQueries({ queryKey: ['players'] })
    },
    onError: (error) => flash(error.message),
  })

  return (
    <form
      className={row}
      onSubmit={(event) => {
        event.preventDefault()
        flash('')
        apply.mutate()
      }}
    >
      <input
        type="text"
        className={field}
        pattern="[A-Za-z0-9_]{1,16}"
        title="1-16 letters, digits or underscores"
        placeholder="Player name"
        aria-label="Player name"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <select
        className={field}
        aria-label="Action"
        value={action}
        onChange={(event) => setAction(event.target.value as PlayerAction)}
      >
        {Object.entries(ACTIONS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <Button disabled={apply.isPending}>Apply</Button>
    </form>
  )
}

export function PlayersPage() {
  const players = useQuery({ queryKey: ['players'], queryFn: api.players, gcTime: 0 })
  return (
    <>
      <h1>Players</h1>
      {players.data?.error ? (
        <Notice>{players.data.error}</Notice>
      ) : players.isError ? (
        <Notice>{players.error.message}</Notice>
      ) : (
        <p>{players.data ? players.data.online : 'Loading…'}</p>
      )}
      <ActionForm />
      {players.data && (
        <>
          <h2>Whitelist</h2>
          <Names names={players.data.whitelist} />
          <h2>Operators</h2>
          <Names names={players.data.ops} />
        </>
      )}
    </>
  )
}
