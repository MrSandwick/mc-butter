import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { Icon } from './icons'

type Tone = 'success' | 'error'
interface FlashState {
  flash?: string
  tone?: Tone
}

const FlashContext = createContext<(message: string, tone?: Tone) => void>(() => {})

/** Show a one-off message. It is cleared by the next navigation. */
export const useFlash = () => useContext(FlashContext)

const TONES = {
  success: { icon: 'check', box: 'bg-ok-soft', mark: 'text-ok-ink' },
  error: { icon: 'alert', box: 'bg-danger-soft', mark: 'text-danger-ink' },
} as const

export function Notice({ tone = 'success', children }: { tone?: Tone; children: ReactNode }) {
  const style = TONES[tone]
  return (
    <div className={`mb-4 flex gap-3 rounded-lg border border-line p-3.5 text-sm ${style.box}`}>
      <Icon name={style.icon} className={`mt-0.5 size-4 ${style.mark}`} />
      <p className="min-w-0 whitespace-pre-wrap wrap-anywhere" role="status">
        {children}
      </p>
    </div>
  )
}

/**
 * Page frame with the message banner above the page content.
 * To show a message on another page, navigate there with `state: { flash, tone }`.
 */
export function FlashProvider({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  const location = useLocation()
  // A message belongs to the page it was shown on.
  const [shown, setShown] = useState({ key: '', message: '', tone: 'success' as Tone })
  const arrived = location.state as FlashState | null
  const current =
    shown.key === location.key
      ? shown
      : { message: arrived?.flash ?? '', tone: arrived?.tone ?? 'success' }
  const show = useCallback(
    (message: string, tone: Tone = 'success') => setShown({ key: location.key, message, tone }),
    [location.key],
  )

  return (
    <FlashContext value={show}>
      <div className="min-h-screen md:flex">
        {nav}
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
            {current.message && <Notice tone={current.tone}>{current.message}</Notice>}
            {children}
          </div>
        </main>
      </div>
    </FlashContext>
  )
}
