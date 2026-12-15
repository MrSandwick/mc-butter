import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import type { PublicServer } from '../api/types'
import { Notice } from '../components/flash'
import { Icon, Logo } from '../components/icons'
import { card, Loading, PageHeader } from '../components/ui'

const TYPES = { paper: 'Paper', fabric: 'Fabric', vanilla: 'Vanilla' }
const badge = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium'

function ServerCard({ server }: { server: PublicServer }) {
  const { players } = server
  return (
    <article className={`${card} p-5`} aria-label={server.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold wrap-anywhere">{server.name}</h2>
        {/* The word and the icon carry the state; colour only supports them. */}
        <span
          className={`${badge} ${server.online ? 'bg-ok-soft text-ok-ink' : 'bg-danger-soft text-danger-ink'}`}
        >
          <Icon name={server.online ? 'check' : 'alert'} className="size-3" />
          {server.online ? 'Online' : 'Offline'}
        </span>
      </div>
      <p className="mt-2 flex flex-wrap gap-2">
        <span className={`${badge} bg-sunken ring-1 ring-line`}>{TYPES[server.type]}</span>
        <span className={`${badge} bg-sunken ring-1 ring-line`}>
          {server.modded ? 'Modded' : 'No mods'}
        </span>
      </p>
      {server.motd && (
        <p className="mt-3 text-sm text-muted whitespace-pre-wrap wrap-anywhere">{server.motd}</p>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Version</dt>
          <dd className="font-medium wrap-anywhere">{server.version ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Players</dt>
          <dd className="font-medium tabular-nums">
            {players ? `${players.online} / ${players.max}` : '—'}
          </dd>
        </div>
        {server.address && (
          <div className="col-span-2">
            <dt className="text-xs text-muted">How to join</dt>
            <dd className="font-mono font-medium select-all wrap-anywhere">{server.address}</dd>
          </div>
        )}
      </dl>
      {players && players.names.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Players online">
          {players.names.map((name, index) => (
            <li key={`${index}-${name}`} className={`${badge} bg-accent-soft text-accent-ink`}>
              {name}
            </li>
          ))}
        </ul>
      )}
      {server.mods.length > 0 && (
        <details className="mt-4 border-t border-line pt-3">
          <summary className="text-sm font-medium">Mods ({server.mods.length})</summary>
          <ul className="mt-2 divide-y divide-line text-sm">
            {server.mods.map((mod, index) => (
              <li key={`${index}-${mod.name}`} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 wrap-anywhere">{mod.name}</span>
                <span className="min-w-0 text-right text-muted wrap-anywhere">{mod.version}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}

export function GuestPage() {
  const data = useQuery({
    queryKey: ['public-servers'],
    queryFn: api.publicServers,
    refetchInterval: 15_000,
  })
  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6 flex items-center gap-2.5">
        <Logo />
        <strong className="text-base font-semibold tracking-tight">MC Butter</strong>
      </div>
      <PageHeader title="Our servers" description="Refreshes every 15 seconds." />
      {data.isError && <Notice tone="error">Cannot load the server list right now.</Notice>}
      {data.data ? (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {data.data.servers.map((server) => (
            <ServerCard key={server.name} server={server} />
          ))}
        </div>
      ) : (
        !data.isError && <Loading />
      )}
    </main>
  )
}
