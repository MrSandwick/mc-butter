import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useRef } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { api, downloadUrl } from '../api/client'
import { useSelection } from '../auth/servers'
import type { Entry } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Icon } from '../components/icons'
import {
  action,
  Button,
  card,
  Loading,
  PageHeader,
  row,
  table,
  tableCell,
  tableHead,
} from '../components/ui'
import { filesUrl, editUrl } from './paths'
import { fileSize } from './size'

/** Narrow screens show the icon only; screen readers still get the words. */
const actionLabel = 'sr-only sm:not-sr-only'

function useFileChanged() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ['files'] })
}

/** "server / config / mods", each part a link to that folder. */
function Breadcrumbs({ path }: { path: string }) {
  const parts = path ? path.split('/') : []
  const link = 'font-medium text-accent-ink hover:underline'
  const { to } = useSelection()
  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-2 text-sm wrap-anywhere">
      <Icon name="files" className="size-4 text-muted" />
      <Link className={link} to={to('/files')}>
        server
      </Link>
      {parts.map((part, index) => (
        <Fragment key={index}>
          <span className="text-muted" aria-hidden="true">
            /
          </span>
          {index === parts.length - 1 ? (
            <span aria-current="location">{part}</span>
          ) : (
            <Link className={link} to={to(filesUrl(parts.slice(0, index + 1).join('/')))}>
              {part}
            </Link>
          )}
        </Fragment>
      ))}
    </p>
  )
}

function UploadForm({ folder }: { folder: string }) {
  const flash = useFlash()
  const changed = useFileChanged()
  const input = useRef<HTMLInputElement>(null)
  const { server } = useSelection()
  const upload = useMutation({
    mutationFn: (file: File) => api.upload(server, folder, file),
    onSuccess: ({ message }) => {
      flash(message)
      if (input.current) input.current.value = ''
      return changed()
    },
    onError: (error) => flash(error.message, 'error'),
  })

  return (
    <div className="mb-6 rounded-xl border-2 border-dashed border-line bg-surface p-4">
      <form
        className={`${row} justify-between`}
        onSubmit={(event) => {
          event.preventDefault()
          const file = input.current?.files?.[0]
          if (!file) return
          flash('')
          upload.mutate(file)
        }}
      >
        <input
          ref={input}
          type="file"
          className="min-w-0 flex-1 text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-sunken file:px-3.5 file:py-2 file:text-sm file:font-medium file:text-ink"
          aria-label="File to upload"
          required
        />
        <Button icon="upload" disabled={upload.isPending}>
          {upload.isPending ? 'Uploading…' : 'Upload here'}
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted">An upload replaces a file with the same name.</p>
    </div>
  )
}

function EntryRow({ entry }: { entry: Entry }) {
  const flash = useFlash()
  const { server, to } = useSelection()
  const changed = useFileChanged()
  const trash = useMutation({
    mutationFn: () => api.trash(server, entry.path),
    onSuccess: ({ message }) => {
      flash(message)
      return changed()
    },
    onError: (error) => flash(error.message, 'error'),
  })

  return (
    <tr className="hover:bg-sunken">
      <td className={`${tableCell} wrap-anywhere`}>
        <span className="flex items-center gap-2.5">
          <Icon
            name={entry.is_dir ? 'files' : 'file'}
            className={`size-4 ${entry.is_dir ? 'text-accent-ink' : 'text-muted'}`}
          />
          {entry.is_dir ? (
            <Link className="font-medium hover:underline" to={to(filesUrl(entry.path))}>
              {entry.name}/
            </Link>
          ) : (
            <span className="min-w-0">
              {entry.name}
              {entry.is_link && <span className="text-muted"> (link)</span>}
            </span>
          )}
        </span>
      </td>
      <td
        className={`${tableCell} hidden whitespace-nowrap text-muted tabular-nums sm:table-cell`}
        title={entry.is_dir ? undefined : `${entry.size} bytes`}
      >
        {entry.is_dir ? '' : fileSize(entry.size)}
      </td>
      <td className={tableCell}>
        {/* On narrow screens the other actions make way for the delete confirmation. */}
        <div className="flex items-center justify-end gap-1 max-sm:[&:has(details[open])>a]:hidden">
          {!entry.is_dir && (
            <>
              <Link className={action} to={to(editUrl(entry.path))} title="Edit">
                <Icon name="edit" />
                <span className={actionLabel}>Edit</span>
              </Link>
              {/* A plain link: the browser streams the download to disk. */}
              <a className={action} href={downloadUrl(server, entry.path)} title="Download">
                <Icon name="download" />
                <span className={actionLabel}>Download</span>
              </a>
            </>
          )}
          <details className="flex flex-row-reverse items-center gap-1">
            <summary className={`${action} list-none hover:text-danger-ink`} title="Delete">
              <Icon name="trash" />
              <span className={actionLabel}>Delete</span>
            </summary>
            <Button
              variant="danger"
              className="py-1 whitespace-nowrap"
              disabled={trash.isPending}
              onClick={() => trash.mutate()}
            >
              Move to trash
            </Button>
          </details>
        </div>
      </td>
    </tr>
  )
}

export function FilesPage() {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const { server, to } = useSelection()
  const listing = useQuery({
    queryKey: ['files', server, path],
    queryFn: () => api.files(server, path),
    gcTime: 0,
  })

  // A folder that cannot be opened sends you back to the top with the reason.
  if (listing.isError && path) {
    return (
      <Navigate to={to('/files')} replace state={{ flash: listing.error.message, tone: 'error' }} />
    )
  }

  const data = listing.data
  const current = data?.path ?? ''
  return (
    <>
      <PageHeader title="Files" description="The server's data folder." />
      <Breadcrumbs path={current} />
      {listing.isError && <Notice tone="error">{listing.error.message}</Notice>}
      {listing.isPending ? (
        <Loading />
      ) : (
        <>
          <UploadForm key={current} folder={current} />
          <div className={`${card} overflow-x-auto`}>
            <table className={table}>
              <thead>
                <tr>
                  <th className={tableHead}>Name</th>
                  <th className={`${tableHead} hidden sm:table-cell`}>Size</th>
                  <th className={tableHead} aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data && data.parent !== null && (
                  <tr className="hover:bg-sunken">
                    <td className={tableCell}>
                      <span className="flex items-center gap-2.5">
                        <Icon name="up" className="size-4 text-muted" />
                        <Link
                          className="px-1 font-medium hover:underline"
                          to={to(filesUrl(data.parent))}
                          title="Parent folder"
                        >
                          ..
                        </Link>
                      </span>
                    </td>
                    <td className={`${tableCell} hidden sm:table-cell`} />
                    <td className={tableCell} />
                  </tr>
                )}
                {data?.entries.map((entry) => <EntryRow key={entry.path} entry={entry} />)}
              </tbody>
            </table>
            {data?.entries.length === 0 && (
              <p className="border-t border-line p-4 text-center text-sm text-muted">
                This folder is empty.
              </p>
            )}
          </div>
        </>
      )}
    </>
  )
}
