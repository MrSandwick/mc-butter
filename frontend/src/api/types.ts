// Shapes returned by app/main.py. Keep the two in step.

export interface Session {
  logged_in: boolean
  csrf: string
}

export interface Pod {
  name: string
  phase: string
  ready: boolean
  restarts: number
}

export interface ServerStatus {
  desired: number
  ready: number
  pods: Pod[]
}

export interface Players {
  online: string | null
  error: string | null
  whitelist: string[]
  ops: string[]
}

export type PlayerAction = 'whitelist-add' | 'whitelist-remove' | 'op' | 'deop' | 'kick'

export interface Entry {
  name: string
  path: string
  is_dir: boolean
  is_link: boolean
  size: number
}

export interface Listing {
  path: string
  parent: string | null
  entries: Entry[]
}

export interface FileContent {
  path: string
  content: string
}

export interface Message {
  message: string
}
