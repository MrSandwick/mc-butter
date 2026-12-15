import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import { useSelection } from '../auth/servers'
import type { ServerStatus } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Icon } from '../components/icons'
import {
  Button,
  card,
  Loading,
  PageHeader,
  row,
  SectionTitle,
  table,
  tableCell,
  tableHead,
} from '../components/ui'

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={`${card} flex flex-col justify-between p-3 sm:p-4`}>
      <dt className="text-xs text-muted sm:text-sm">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold">{value}</dd>
    </div>
  )
}

function Status({ status }: { status: ServerStatus }) {
  const up = status.ready >= 1
  return (
    <>
      <div className={`${card} mb-4 flex items-center gap-4 p-5`}>
        {/* The words and the icon carry the state; colour only supports them. */}
        <span
          className={`flex size-12 items-center justify-center rounded-full ${
            up ? 'bg-ok-soft text-ok-ink' : 'bg-danger-soft text-danger-ink'
          }`}
        >
          <Icon name={up ? 'check' : 'alert'} className="size-6" />
        </span>
        <div>
          <p className="text-2xl font-semibold">{up ? 'Online' : 'Not ready'}</p>
          <p className="text-sm text-muted">
            {status.ready} of {status.desired} replicas ready
          </p>
        </div>
      </div>
      <dl className="mb-8 grid grid-cols-3 gap-2 sm:gap-4">
        <Stat label="Ready replicas" value={`${status.ready} / ${status.desired}`} />
        <Stat label="Server pods" value={status.pods.length} />
        <Stat
          label="Container restarts"
          value={status.pods.reduce((total, pod) => total + pod.restarts, 0)}
        />
      </dl>

      <SectionTitle count={status.pods.length}>Pods</SectionTitle>
      <div className={`${card} overflow-x-auto`}>
        <table className={table}>
          <thead>
            <tr>
              {['Pod', 'Phase', 'Ready', 'Restarts'].map((title) => (
                <th key={title} className={tableHead}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {status.pods.map((pod) => (
              <tr key={pod.name}>
                <td className={`${tableCell} font-mono whitespace-nowrap`}>{pod.name}</td>
                <td className={tableCell}>{pod.phase}</td>
                <td className={tableCell}>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                      pod.ready ? 'bg-ok-soft text-ok-ink' : 'bg-warn-soft text-warn-ink'
                    }`}
                  >
                    <Icon name={pod.ready ? 'check' : 'alert'} className="size-3" />
                    {pod.ready ? 'yes' : 'no'}
                  </span>
                </td>
                <td className={`${tableCell} tabular-nums`}>{pod.restarts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function RestartForm() {
  const client = useQueryClient()
  const flash = useFlash()
  const [confirmed, setConfirmed] = useState(false)
  const { server } = useSelection()
  const restart = useMutation({
    mutationFn: () => api.restart(server),
    onSuccess: ({ message }) => {
      flash(message)
      return client.invalidateQueries({ queryKey: ['status'] })
    },
    onError: (error) => flash(error.message, 'error'),
    onSettled: () => setConfirmed(false),
  })

  return (
    <section className={`${card} mt-8 border-l-4 border-l-danger p-5`}>
      <h2 className="text-base font-semibold">Restart</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        Players are disconnected while the server restarts.
      </p>
      <form
        className={`${row} justify-between`}
        onSubmit={(event) => {
          event.preventDefault()
          flash('')
          restart.mutate()
        }}
      >
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            required
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          I want to restart now
        </label>
        <Button variant="danger" icon="restart" disabled={restart.isPending}>
          Restart server
        </Button>
      </form>
    </section>
  )
}

export function StatusPage() {
  const { server } = useSelection()
  const status = useQuery({
    queryKey: ['status', server],
    queryFn: () => api.status(server),
    refetchInterval: 5000,
  })
  return (
    <>
      <PageHeader title="Server status" description="Refreshes every 5 seconds." />
      {status.isError ? (
        <Notice tone="error">{status.error.message}</Notice>
      ) : status.data ? (
        <Status status={status.data} />
      ) : (
        <Loading />
      )}
      <RestartForm />
    </>
  )
}
