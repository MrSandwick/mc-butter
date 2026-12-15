import { useEffect, useRef, useState } from 'react'
import type { PublicServer } from '../api/types'
import { field } from './ui'

/**
 * A server may have 2 mods or 200, so the list opens in its own window and the card
 * that leads to it never changes size.
 */
export function ModList({ server }: { server: PublicServer }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm font-medium transition-colors hover:bg-accent-soft"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span>
          {server.mods.length === 1 ? 'See the 1 mod' : `See all ${server.mods.length} mods`}
        </span>
        <span aria-hidden="true">›</span>
      </button>
      {open && <ModWindow server={server} onClose={() => setOpen(false)} />}
    </>
  )
}

function ModWindow({ server, onClose }: { server: PublicServer; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const found = server.mods.filter((mod) => mod.name.toLowerCase().includes(wanted))

  useEffect(() => {
    const element = dialog.current
    // A modal window keeps focus inside and closes with Escape.
    if (element?.showModal) element.showModal()
    else element?.setAttribute('open', '')
  }, [])

  return (
    <dialog
      ref={dialog}
      className="m-auto h-[min(36rem,85vh)] w-[min(28rem,92vw)] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60"
      aria-label={`Mods on ${server.name}`}
      onClose={onClose}
      // A click on the dialog element itself is a click on the dimmed area around it.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="flex h-full flex-col">
        <div className="border-b border-line p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold wrap-anywhere">Mods on {server.name}</h2>
              <p className="text-sm text-muted" role="status">
                {wanted
                  ? `${found.length} of ${server.mods.length} shown`
                  : `${server.mods.length} in total`}
              </p>
            </div>
            <button
              type="button"
              className="shrink-0 rounded-md border border-line px-2.5 py-1 text-xs font-medium hover:bg-sunken"
              onClick={onClose}
            >
              Close
            </button>
          </div>
          <input
            type="search"
            className={`${field} w-full`}
            placeholder="Search mods"
            aria-label="Search mods"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain px-4 text-sm">
          {found.map((mod, index) => (
            <li key={`${index}-${mod.name}`} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 wrap-anywhere">{mod.name}</span>
              <span className="max-w-[45%] text-right text-muted wrap-anywhere">{mod.version}</span>
            </li>
          ))}
          {found.length === 0 && <li className="py-6 text-center text-muted">No mod has that name.</li>}
        </ul>
      </div>
    </dialog>
  )
}
