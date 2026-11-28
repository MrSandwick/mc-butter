export const filesUrl = (path: string) =>
  path ? `/files?${new URLSearchParams({ path })}` : '/files'

export const editUrl = (path: string) => `/edit?${new URLSearchParams({ path })}`

export const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0))
