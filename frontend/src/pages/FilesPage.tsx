import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { api, downloadUrl } from '../api/client'
import type { Entry } from '../api/types'
import { Notice, useFlash } from '../components/flash'
import { Button, cell, row, table } from '../components/ui'
import { editUrl, filesUrl } from './paths'

function useFileChanged() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ['files'] })
}

function UploadForm({ folder }: { folder: string }) {
  const flash = useFlash()
  const changed = useFileChanged()
  const input = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: (file: File) => api.upload(folder, file),
    onSuccess: ({ message }) => {
      flash(message)
      if (input.current) input.current.value = ''
      return changed()
    },
    onError: (error) => flash(error.message),
  })

  return (
    <form
      className={row}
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
        className="file:mr-3 file:cursor-pointer file:rounded file:border file:border-line file:px-3 file:py-1.5"
        aria-label="File to upload"
        required
      />
      <Button disabled={upload.isPending}>{upload.isPending ? 'Uploading…' : 'Upload here'}</Button>
    </form>
  )
}

function EntryRow({ entry }: { entry: Entry }) {
  const flash = useFlash()
  const changed = useFileChanged()
  const trash = useMutation({
    mutationFn: () => api.trash(entry.path),
    onSuccess: ({ message }) => {
      flash(message)
      return changed()
    },
    onError: (error) => flash(error.message),
  })

  return (
    <tr>
      <td className={cell}>
        {entry.is_dir ? (
          <Link to={filesUrl(entry.path)}>{entry.name}/</Link>
        ) : (
          <>
            {entry.name}
            {entry.is_link && ' (link)'}
          </>
        )}
      </td>
      <td className={cell}>{entry.is_dir ? '' : entry.size}</td>
      <td className={cell}>
        {!entry.is_dir && (
          <>
            <Link className="mr-3" to={editUrl(entry.path)}>
              Edit
            </Link>
            {/* A plain link: the browser streams the download to disk. */}
            <a className="mr-3" href={downloadUrl(entry.path)}>
              Download
            </a>
          </>
        )}
        <details className="inline-block">
          <summary>Delete</summary>
          <Button variant="danger" disabled={trash.isPending} onClick={() => trash.mutate()}>
            Move to trash
          </Button>
        </details>
      </td>
    </tr>
  )
}

export function FilesPage() {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const listing = useQuery({ queryKey: ['files', path], queryFn: () => api.files(path), gcTime: 0 })

  // A folder that cannot be opened sends you back to the top with the reason.
  if (listing.isError && path) {
    return <Navigate to="/files" replace state={{ flash: listing.error.message }} />
  }

  const data = listing.data
  const current = data?.path ?? ''
  return (
    <>
      <h1>Files</h1>
      <p>
        <Link to="/files">server</Link>
        {current && ` / ${current}`}
      </p>
      {listing.isError && <Notice>{listing.error.message}</Notice>}
      {listing.isPending ? (
        <p>Loading…</p>
      ) : (
        <>
          <UploadForm key={current} folder={current} />
          <p>An upload replaces a file with the same name.</p>
          <table className={table}>
            <thead>
              <tr>
                <th className={cell}>Name</th>
                <th className={cell}>Size (bytes)</th>
                <th className={cell} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data && data.parent !== null && (
                <tr>
                  <td className={cell}>
                    <Link to={filesUrl(data.parent)}>..</Link>
                  </td>
                  <td className={cell} />
                  <td className={cell} />
                </tr>
              )}
              {data?.entries.map((entry) => <EntryRow key={entry.path} entry={entry} />)}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}
