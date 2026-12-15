export type Kind = 'grass' | 'bench' | 'pancake'

export interface Block {
  key: string
  kind: Kind
  x: number
  y: number
  /** Another block stands on this one. */
  covered: boolean
}

/*
 * One corner as [i, j, level, what]: i runs down to the right, j down to the left.
 * A terrace tallest at the back, stepping down towards the front; nothing floats.
 */
const TERRACE = [
  [0, 0, 0, 'grass'], [0, 0, 1, 'grass'], [0, 0, 2, 'peak'],
  [1, 0, 0, 'grass'], [1, 0, 1, 'step'],
  [0, 1, 0, 'grass'], [0, 1, 1, 'grass'],
  [1, 1, 0, 'grass'], [2, 0, 0, 'grass'],
  [3, 2, 0, 'pancake'],
] as const

/* The right corner mirrors the left, with the two feature blocks swapped. */
const CORNERS = [
  { sign: -1, peak: 'pancake', step: 'bench', mirror: false },
  { sign: 1, peak: 'bench', step: 'pancake', mirror: true },
] as const

/** Every block for a scene `width` pixels wide, in drawing order (back to front). */
export function layout(width: number) {
  const w = Math.max(18, Math.min(48, width / 24))
  const y0 = w * 3.2
  const cx = width / 2
  const half = Math.floor(width / 2 / w) - 2

  const blocks: Block[] = [
    // The low centrepiece.
    { key: 'middle-0', kind: 'grass', x: cx, y: y0 + w * 2.6, covered: true },
    { key: 'middle-1', kind: 'pancake', x: cx, y: y0 + w * 1.6, covered: false },
  ]
  for (const corner of CORNERS) {
    const column = corner.sign * half
    const cells = TERRACE.map(([i, j, level, what]) => {
      const [a, b] = corner.mirror ? [j, i] : [i, j]
      const kind: Kind = what === 'peak' ? corner.peak : what === 'step' ? corner.step : what
      return { a, b, level, kind }
    }).sort((p, q) => p.a + p.b - (q.a + q.b) || p.level - q.level)

    for (const { a, b, level, kind } of cells) {
      blocks.push({
        key: `${corner.sign}-${a}-${b}-${level}`,
        kind,
        x: cx + (column + a - b) * w,
        y: y0 + ((a + b) * w) / 2 - level * w + (column % 2 ? w / 2 : 0),
        covered: cells.some((c) => c.a === a && c.b === b && c.level === level + 1),
      })
    }
  }

  return { w, height: w * 8, floorTop: y0 + w * 2, blocks }
}
