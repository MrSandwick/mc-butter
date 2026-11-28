import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import { useFlash } from '../components/flash'
import { Button, field, PageHeader, SectionTitle, terminal } from '../components/ui'

function lineColour(line: string) {
  if (/\b(ERROR|FATAL|SEVERE)\b/.test(line)) return 'text-[#ff9a8d]'
  if (/\bWARN(ING)?\b/.test(line)) return 'text-[#ffab70]'
  return undefined
}

function ServerLog() {
  const logs = useQuery({ queryKey: ['logs'], queryFn: api.logs, refetchInterval: 5000 })
  const text = logs.isError ? logs.error.message : (logs.data ?? 'Loading…')
  // Every line is rendered as React text, so markup in the log stays harmless.
  return (
    <pre className={`${terminal} h-112`} aria-label="Server log" tabIndex={0}>
      {text.split('\n').map((line, index) => (
        <span key={index} className={lineColour(line)}>
          {index > 0 && '\n'}
          {line}
        </span>
      ))}
    </pre>
  )
}

export function ConsolePage() {
  const flash = useFlash()
  const [command, setCommand] = useState('')
  const send = useMutation({
    mutationFn: api.command,
    onSuccess: () => setCommand(''),
    onError: (error) => flash(error.message, 'error'),
  })

  return (
    <>
      <PageHeader title="Console" description="Send commands to the server and follow its log." />
      <form
        className="mb-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          flash('')
          send.mutate(command)
        }}
      >
        <input
          type="text"
          className={`${field} min-w-0 flex-1 font-mono`}
          placeholder="say Hello"
          aria-label="Command"
          required
          autoFocus
          value={command}
          onChange={(event) => setCommand(event.target.value)}
        />
        <Button icon="send" disabled={send.isPending}>
          Send
        </Button>
      </form>
      {send.data && (
        <pre className={`${terminal} mb-6 max-h-80`} aria-label="Command output">
          {send.data.output}
        </pre>
      )}
      <SectionTitle>Server log (last 200 lines)</SectionTitle>
      <ServerLog />
    </>
  )
}
