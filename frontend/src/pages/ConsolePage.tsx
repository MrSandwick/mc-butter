import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import { useFlash } from '../components/flash'
import { Button, field, output, row } from '../components/ui'

function ServerLog() {
  const logs = useQuery({ queryKey: ['logs'], queryFn: api.logs, refetchInterval: 5000 })
  // Rendered as React text, so markup in the log stays harmless.
  return (
    <pre className={`${output} max-h-120`} aria-label="Server log">
      {logs.isError ? logs.error.message : (logs.data ?? 'Loading…')}
    </pre>
  )
}

export function ConsolePage() {
  const flash = useFlash()
  const [command, setCommand] = useState('')
  const send = useMutation({
    mutationFn: api.command,
    onSuccess: () => setCommand(''),
    onError: (error) => flash(error.message),
  })

  return (
    <>
      <h1>Console</h1>
      <form
        className={row}
        onSubmit={(event) => {
          event.preventDefault()
          flash('')
          send.mutate(command)
        }}
      >
        <input
          type="text"
          className={`${field} flex-1`}
          placeholder="say Hello"
          aria-label="Command"
          required
          autoFocus
          value={command}
          onChange={(event) => setCommand(event.target.value)}
        />
        <Button disabled={send.isPending}>Send</Button>
      </form>
      {send.data && (
        <pre className={output} aria-label="Command output">
          {send.data.output}
        </pre>
      )}
      <h2>Server log (last 200 lines)</h2>
      <ServerLog />
    </>
  )
}
