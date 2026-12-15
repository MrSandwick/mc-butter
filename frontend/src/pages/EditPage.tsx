import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/client'
import { useSelection } from '../auth/servers'
import { useFlash } from '../components/flash'
import { Icon } from '../components/icons'
import { button, Button, card, Loading, PageHeader, row } from '../components/ui'
import { filesUrl, parentOf } from './paths'

function Editor({ path, initial }: { path: string; initial: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const flash = useFlash()
  const [content, setContent] = useState(initial)
  const { server, to } = useSelection()
  const folder = to(filesUrl(parentOf(path)))
  const save = useMutation({
    mutationFn: () => api.saveFile(server, path, content),
    onSuccess: () => client.invalidateQueries({ queryKey: ['files'] }),
  })

  return (
    <form
      className={`${card} overflow-hidden`}
      onSubmit={(event) => {
        event.preventDefault()
        flash('')
        save.mutate(undefined, {
          onSuccess: ({ message }) => navigate(folder, { state: { flash: message } }),
          // Stay here so that a failed save does not lose the edits.
          onError: (error) => flash(error.message, 'error'),
        })
      }}
    >
      <div className="flex items-center gap-2 border-b border-line bg-sunken px-4 py-2.5">
        <Icon name="file" className="size-4 text-muted" />
        <span className="min-w-0 font-mono text-sm wrap-anywhere">{path}</span>
        {content !== initial && (
          <span className="ml-auto shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn-ink">
            Unsaved changes
          </span>
        )}
      </div>
      <textarea
        className="block min-h-[60vh] w-full resize-y bg-surface p-4 font-mono text-[13px] leading-relaxed -outline-offset-2"
        spellCheck={false}
        aria-label="File content"
        value={content}
        onChange={(event) => setContent(event.target.value)}
      />
      <div className={`${row} justify-end border-t border-line bg-sunken px-4 py-3`}>
        <Link className={button('quiet')} to={folder}>
          Cancel
        </Link>
        <Button icon="check" disabled={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

export function EditPage() {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const { server, to } = useSelection()
  const file = useQuery({
    queryKey: ['content', server, path],
    queryFn: () => api.fileContent(server, path),
    gcTime: 0, // always open the file as it is on disk now
    refetchOnReconnect: false,
  })

  if (file.isError && !file.data) {
    return <Navigate to={to('/files')} replace state={{ flash: file.error.message, tone: 'error' }} />
  }

  return (
    <>
      <PageHeader title="Edit file" />
      {file.data ? <Editor key={path} path={path} initial={file.data.content} /> : <Loading />}
    </>
  )
}
