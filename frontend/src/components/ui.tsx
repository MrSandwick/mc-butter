import type { ComponentProps, ReactNode } from 'react'
import { Icon, type IconName } from './icons'

const VARIANTS = {
  primary: 'border-accent-line bg-accent font-semibold text-on-accent shadow-sm hover:bg-accent-strong',
  danger: 'border-transparent bg-danger text-white shadow-sm hover:bg-danger-strong',
  quiet: 'border-line bg-surface text-ink hover:bg-sunken',
}

type Variant = keyof typeof VARIANTS

export const button = (variant: Variant = 'primary') =>
  `inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${VARIANTS[variant]}`

type ButtonProps = ComponentProps<'button'> & { variant?: Variant; icon?: IconName }

export function Button({ variant, icon, className = '', children, ...props }: ButtonProps) {
  return (
    <button className={`${button(variant)} ${className}`} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

/** A small button-like link for row actions. */
export const action =
  'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-ink'

export const field =
  'rounded-lg border border-line bg-surface px-3.5 py-2 text-sm text-ink shadow-sm placeholder:text-muted'
export const row = 'flex flex-wrap items-center gap-3'
export const card = 'rounded-xl border border-line bg-surface shadow-card'
export const tableHead =
  'border-b border-line px-4 py-2.5 text-left text-xs font-semibold tracking-wide whitespace-nowrap text-muted uppercase'
export const tableCell = 'border-b border-line px-4 py-3 text-left align-middle text-sm'
export const table = 'w-full border-collapse [&_tbody_tr:last-child>td]:border-b-0'
/** Log and command output looks like a terminal in both colour schemes. */
export const terminal =
  'overflow-auto rounded-xl border border-line bg-[#0e0905] p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-[#f3e4c6]'

export function PageHeader({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
    </header>
  )
}

export function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="text-base font-semibold">{children}</h2>
      {count !== undefined && (
        <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">
          {count}
        </span>
      )}
    </div>
  )
}

export function Loading() {
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-muted">
      <span
        className="size-4 animate-spin rounded-full border-2 border-line border-t-accent-ink motion-reduce:animate-none"
        aria-hidden="true"
      />
      Loading…
    </p>
  )
}
