// Inline SVG, so the Content-Security-Policy needs no exceptions and there is no icon dependency.
const PATHS = {
  status: 'M3 12h4l3-8 4 16 3-8h4',
  console: 'M4 17l6-5-6-5M12 19h8',
  players:
    'M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 20v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  files: 'M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  check: 'M20 6L9 17l-5-5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  restart: 'M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
  up: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  send: 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
}

export type IconName = keyof typeof PATHS

export function Icon({ name, className = 'size-4' }: { name: IconName; className?: string }) {
  return (
    <svg
      className={`shrink-0 ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/** Pancakes with a pat of butter. Keep in step with assets/favicon.svg. */
export function Logo({ className = 'size-9' }: { className?: string }) {
  return (
    <svg className={`shrink-0 ${className}`} viewBox="0 0 64 64" aria-hidden="true">
      {/* Three pancakes, bottom first: a darker edge under a golden top. */}
      <g stroke="#9a5518" strokeWidth="1.5" strokeLinejoin="round">
        <path fill="#d9892b" d="M5 46v5c0 5 12 9 27 9s27-4 27-9v-5z" />
        <ellipse fill="#f6c06a" cx="32" cy="46" rx="27" ry="9" />
        <path fill="#d9892b" d="M6 37v5c0 5 11.6 9 26 9s26-4 26-9v-5z" />
        <ellipse fill="#f6c06a" cx="32" cy="37" rx="26" ry="9" />
        <path fill="#d9892b" d="M5 28v5c0 5 12 9 27 9s27-4 27-9v-5z" />
        <ellipse fill="#fbd084" cx="32" cy="28" rx="27" ry="9.5" />
      </g>
      {/* Syrup: a pool with drips over the edge */}
      <g fill="none" stroke="#b0561a" strokeWidth="5" strokeLinecap="round">
        <path d="M18 30v10" />
        <path d="M39 31v14" />
        <path d="M48 29v7" />
      </g>
      <ellipse fill="#b0561a" cx="32" cy="28" rx="19" ry="6" />
      {/* A pat of butter */}
      <g stroke="#c48500" strokeWidth="1.2" strokeLinejoin="round">
        <path fill="#ffd33d" d="M20 16l12 5.5v9L20 25z" />
        <path fill="#f2b100" d="M44 16l-12 5.5v9L44 25z" />
        <path fill="#fff09c" d="M20 16l12-5.5L44 16l-12 5.5z" />
      </g>
    </svg>
  )
}
