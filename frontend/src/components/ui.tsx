import type { ComponentProps } from 'react'

const VARIANTS = {
  primary: 'bg-accent text-white border-transparent',
  danger: 'bg-danger text-white border-transparent',
  quiet: 'bg-transparent border-line',
}

type ButtonProps = ComponentProps<'button'> & { variant?: keyof typeof VARIANTS }

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  return <button className={`rounded border px-3 py-1.5 ${VARIANTS[variant]} ${className}`} {...props} />
}

export const field = 'rounded border border-line px-3 py-1.5'
export const row = 'flex flex-wrap items-center gap-2'
export const output = 'overflow-auto bg-shade p-3 font-mono text-sm whitespace-pre-wrap'
export const table = 'w-full border-collapse'
export const cell = 'border-b border-line p-1.5 text-left align-top wrap-anywhere'
