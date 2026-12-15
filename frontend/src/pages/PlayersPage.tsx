import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import { useSelection } from '../auth/servers'
import type { PlayerAction } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Icon } from '../components/icons'
import { Button, card, field, Loading, PageHeader, row, SectionTitle } from '../components/ui'

const ACTIONS: Record<PlayerAction, string> = {
  'whitelist-add': 'Add to whitelist',
  'whitelist-remove': 'Remove from whitelist',
  op: 'Make operator',
  deop: 'Remove operator',
  kick: 'Kick',
}

function Names({ title, names }: { title: string; names: string[] }) {
  return (
    <section>
      <SectionTitle count={names.length}>{title}</SectionTitle>
      <div className={card}>
        {names.length === 0 ? (
          <p className="p-4 text-sm text-muted">None found</p>
        ) : (
          <ul className="divide-y divide-line">
            {names.map((name, index) => (
              <li key={`${index}-${name}`} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  className="flex size-8 items-center justify-center rounded-md bg-accent-soft text-sm font-semibold text-accent-ink uppercase"
                  aria-hidden="true"
                >
                  {name.charAt(0)}
                </span>
                <span className="min-w-0 text-sm font-medium wrap-anywhere">{name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function ActionForm() {
  const client = useQueryClient()
  const flash = useFlash()
  const [name, setName] = useState('')
  const { server } = useSelection()
  const [action, setAction] = useState<PlayerAction>('whitelist-add')
  const apply = useMutation({
    mutationFn: () => api.playerAction(server, action, name),
    onSuccess: ({ message }) => {
      flash(message)
      setName('')
      return client.invalidateQueries({ queryKey: ['players'] })
    },
    onError: (error) => flash(error.message, 'error'),
  })

  return (
    <form
      className={`${card} ${row} mb-8 p-4`}
      onSubmit={(event) => {
        event.preventDefault()
        flash('')
        apply.mutate()
      }}
    >
      <input
        type="text"
        className={`${field} min-w-48 flex-1`}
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
  const { server } = useSelection()
  const players = useQuery({
    queryKey: ['players', server],
    queryFn: () => api.players(server),
    gcTime: 0,
  })
  const failure = players.data?.error ?? (players.isError ? players.error.message : null)
  return (
    <>
      <PageHeader title="Players" description="Manage the whitelist, operators and connections." />
      {failure ? (
        <Notice tone="error">{failure}</Notice>
      ) : players.data ? (
        <div className={`${card} mb-4 flex items-center gap-3 p-4`}>
          <Icon name="players" className="size-5 text-accent-ink" />
          <p className="min-w-0 text-sm font-medium wrap-anywhere">{players.data.online}</p>
        </div>
      ) : (
        <Loading />
      )}
      <ActionForm />
      {players.data && (
        <div className="grid items-start gap-6 sm:grid-cols-2">
          <Names title="Whitelist" names={players.data.whitelist} />
          <Names title="Operators" names={players.data.ops} />
        </div>
      )}
    </>
  )
}
