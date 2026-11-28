import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'

const FlashContext = createContext<(message: string) => void>(() => {})

/** Show a one-off message. It is cleared by the next navigation. */
export const useFlash = () => useContext(FlashContext)

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="border-l-4 border-accent bg-shade px-3 py-2 whitespace-pre-wrap" role="status">
      {children}
    </p>
  )
}

/**
 * Page frame with the message banner above the page content.
 * To show a message on another page, navigate there with `state: { flash }`.
 */
export function FlashProvider({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  const location = useLocation()
  // A message belongs to the page it was shown on.
  const [shown, setShown] = useState({ key: '', message: '' })
  const arrivedWith = (location.state as { flash?: string } | null)?.flash ?? ''
  const message = shown.key === location.key ? shown.message : arrivedWith
  const show = useCallback(
    (message: string) => setShown({ key: location.key, message }),
    [location.key],
  )

  return (
    <FlashContext value={show}>
      {nav}
      <main className="mx-auto max-w-5xl p-4">
        {message && <Notice>{message}</Notice>}
        {children}
      </main>
    </FlashContext>
  )
}
