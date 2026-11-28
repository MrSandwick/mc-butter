import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/client'
import { useFlash } from '../components/flash'
import { Button, field, row } from '../components/ui'
import { filesUrl, parentOf } from './paths'

function Editor({ path, initial }: { path: string; initial: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const flash = useFlash()
  const [content, setContent] = useState(initial)
  const folder = filesUrl(parentOf(path))
  const save = useMutation({
    mutationFn: () => api.saveFile(path, content),
    onSuccess: () => client.invalidateQueries({ queryKey: ['files'] }),
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        flash('')
        save.mutate(undefined, {
          onSuccess: ({ message }) => navigate(folder, { state: { flash: message } }),
          // Stay here so that a failed save does not lose the edits.
          onError: (error) => flash(error.message),
        })
      }}
    >
      <textarea
        className={`${field} min-h-[60vh] w-full font-mono`}
        spellCheck={false}
        aria-label="File content"
        value={content}
        onChange={(event) => setContent(event.target.value)}
      />
      <p className={row}>
        <Button disabled={save.isPending}>Save</Button>
        <Link to={folder}>Cancel</Link>
      </p>
    </form>
  )
}

export function EditPage() {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const file = useQuery({
    queryKey: ['content', path],
    queryFn: () => api.fileContent(path),
    gcTime: 0, // always open the file as it is on disk now
    refetchOnReconnect: false,
  })

  if (file.isError && !file.data) {
    return <Navigate to="/files" replace state={{ flash: file.error.message }} />
  }

  return (
    <>
      <h1 className="wrap-anywhere">Edit {path}</h1>
      {file.data ? <Editor key={path} path={path} initial={file.data.content} /> : <p>Loading…</p>}
    </>
  )
}
