import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { PublicServer } from '../api/types'
import { Notice } from '../components/flash'
import { Icon } from '../components/icons'
import { ModList } from '../components/ModList'
import { BlockScene } from '../components/scene/BlockScene'
import { card, Loading } from '../components/ui'

const TYPES = { paper: 'Paper', fabric: 'Fabric', vanilla: 'Vanilla' }
const badge = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium'
/** Up to this many, every player slot gets its own block. */
const MAX_BLOCKS = 40

/** One block per player slot, filled for each player who is on. */
function Slots({ online, max }: { online: number; max: number }) {
  if (max < 1 || max > MAX_BLOCKS) return null
  return (
    <div className="mt-2 flex gap-0.5" aria-hidden="true">
      {Array.from({ length: max }, (_, index) => (
        <span
          key={index}
          className={`h-3 min-w-0 flex-1 rounded-[2px] ${index < online ? 'bg-accent' : 'bg-line'}`}
        />
      ))}
    </div>
  )
}

function Address({ server }: { server: PublicServer }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="rounded-lg border border-line bg-sunken p-3">
      <p className="text-xs text-muted">How to join</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="min-w-0 font-mono text-sm font-medium select-all wrap-anywhere">
          {server.address}
        </span>
        {/* The clipboard exists only over HTTPS; the address can always be selected. */}
        {'clipboard' in navigator && (
          <button
            type="button"
            className="shrink-0 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium hover:bg-accent-soft"
            aria-label={`Copy the address of ${server.name}`}
            onClick={() =>
              navigator.clipboard.writeText(server.address).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </div>
    </div>
  )
}

/** Every card has the same rows in the same order, so neighbours line up. */
function ServerCard({ server }: { server: PublicServer }) {
  const { players } = server
  return (
    <article
      className={`${card} flex flex-col gap-4 border-t-4 p-5 ${server.online ? 'border-t-accent' : 'border-t-line'}`}
      aria-label={server.name}
    >
      <header>
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 text-xl font-semibold tracking-tight wrap-anywhere">
            {server.name}
          </h2>
          {/* The word and the icon carry the state; colour only supports them. */}
          <span
            className={`${badge} shrink-0 ${server.online ? 'bg-ok-soft text-ok-ink' : 'bg-danger-soft text-danger-ink'}`}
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
      </header>

      <p className="line-clamp-2 min-h-10 text-sm text-muted wrap-anywhere">
        {server.online ? server.motd : 'Not answering right now. Try again in a few minutes.'}
      </p>

      <dl className="grid grid-cols-[1fr_auto] items-start gap-x-4">
        <div>
          <dt className="text-xs text-muted">Players</dt>
          <dd>
            <span className="text-2xl font-semibold tabular-nums">
              {players ? `${players.online} / ${players.max}` : '—'}
            </span>
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-xs text-muted">Version</dt>
          <dd className="text-sm font-medium wrap-anywhere">{server.version ?? '—'}</dd>
        </div>
      </dl>
      <div className="-mt-4 min-h-5">
        {players && <Slots online={players.online} max={players.max} />}
      </div>

      {players && players.names.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Players online">
          {players.names.map((name, index) => (
            <li key={`${index}-${name}`} className={`${badge} bg-accent-soft text-accent-ink`}>
              {name}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-col gap-3">
        {server.address && <Address server={server} />}
        {server.mods.length > 0 ? (
          <ModList server={server} />
        ) : (
          // Keeps "How to join" level with the card next to it.
          <div className="h-9.5" aria-hidden="true" />
        )}
      </div>
    </article>
  )
}

export function GuestPage() {
  const data = useQuery({
    queryKey: ['public-servers'],
    queryFn: api.publicServers,
    refetchInterval: 15_000,
  })
  const servers = data.data?.servers
  const up = servers?.filter((server) => server.online).length
  return (
    <div className="title-glow flex min-h-screen flex-col overflow-x-clip">
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-12">
        <header className="mb-8 flex flex-col items-center text-center">
          <h1 className="text-3xl font-semibold tracking-tight">Our Minecraft servers</h1>
          <p className="mt-2 text-sm text-muted">
            {servers ? `${up} of ${servers.length} online. ` : ''}Updates every 15 seconds.
          </p>
        </header>
        {data.isError && <Notice tone="error">Cannot load the server list right now.</Notice>}
        {servers ? (
          <div className="grid auto-rows-fr justify-center gap-5 [grid-template-columns:repeat(auto-fit,min(100%,22rem))]">
            {servers.map((server) => (
              <ServerCard key={server.name} server={server} />
            ))}
          </div>
        ) : (
          !data.isError && <Loading />
        )}
      </main>
      <BlockScene />
    </div>
  )
}
