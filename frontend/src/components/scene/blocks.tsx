import type { Texture } from './textures'

/*
 * Blocks seen from a corner. (x, y) is a block's top corner and w half its width.
 * Only SVG attributes are used, so the Content-Security-Policy needs no exceptions.
 */
interface Place {
  x: number
  y: number
  w: number
}

export function Cube({ faces, x, y, w }: Place & { faces: Texture[] }) {
  const u = w / 8
  const sides = [
    { transform: `matrix(${u} ${u / 2} ${-u} ${u / 2} ${x} ${y})`, shade: 0 },
    { transform: `matrix(${u} ${u / 2} 0 ${u} ${x - w} ${y + w / 2})`, shade: 0.08 },
    { transform: `matrix(${u} ${-u / 2} 0 ${u} ${x} ${y + w})`, shade: 0.28 },
  ]
  return sides.map(({ transform, shade }, face) => (
    <g key={face} transform={transform}>
      {faces[face]?.map(([fill, px, py, width, height], i) => (
        <rect key={i} fill={fill} x={px} y={py} width={width} height={height} />
      ))}
      {shade > 0 && <rect width="8" height="8" fill="#000" opacity={shade} />}
    </g>
  ))
}

/** One flat layer of the stack, drawn around x = 8. */
function Slab({ size, y, height, colours }: { size: number; y: number; height: number; colours: string[] }) {
  const [west, east, north, south] = [8 - size, 8 + size, y - size / 2, y + size / 2]
  return (
    <>
      <path d={`M8 ${north}L${east} ${y}L8 ${south}L${west} ${y}z`} fill={colours[0]} />
      <path d={`M${west} ${y}L8 ${south}v${height}L${west} ${y + height}z`} fill={colours[1]} />
      <path d={`M${east} ${y}L8 ${south}v${height}L${east} ${y + height}z`} fill={colours[2]} />
    </>
  )
}

const CAKE = ['#fbd084', '#e8a247', '#c57a24']
const GAP = ['#5c2f0b', '#5c2f0b', '#3f1f06']
const SYRUP = '#a8501a'
const SYRUP_SHADE = '#8a3f12'
/** Runs of syrup: [distance from the corner, length down the left face, down the right]. */
const RUNS = [[2.4, 1.6, 1.1], [5, 3.2, 2.3]] as const

/** The logo as blocks: three square pancakes, syrup and butter, the same footprint as a cube. */
export function Pancake({ x, y, w }: Place) {
  return (
    <g transform={`translate(${x - w} ${y}) scale(${w / 8}) translate(0 -1.6)`}>
      <Slab size={8} y={11.4} height={2.4} colours={CAKE} />
      <Slab size={6.2} y={10.4} height={1.2} colours={GAP} />
      <Slab size={8} y={8.4} height={2.4} colours={CAKE} />
      <Slab size={6.2} y={7.4} height={1.2} colours={GAP} />
      <Slab size={8} y={5.6} height={2.4} colours={CAKE} />
      <path d="M8 3.2l4.8 2.4L8 8l-4.8-2.4z" fill={SYRUP} />
      {/* Each run goes from the pool across the top, then over the edge. */}
      {RUNS.map(([a, left, right]) => (
        <g key={a}>
          <path d={`M${a} ${5.6 + a / 2}L${a + 1.2} ${6.2 + a / 2}L${a + 3} ${5.3 + a / 2}L${a + 1.8} ${4.7 + a / 2}z`} fill={SYRUP} />
          <path d={`M${a} ${5.6 + a / 2}l1.2 .6v${left}l-1.2-.6z`} fill={SYRUP} />
          <path d={`M${16 - a} ${5.6 + a / 2}L${14.8 - a} ${6.2 + a / 2}L${13 - a} ${5.3 + a / 2}L${14.2 - a} ${4.7 + a / 2}z`} fill={SYRUP} />
          <path d={`M${16 - a} ${5.6 + a / 2}l-1.2 .6v${right}l1.2-.6z`} fill={SYRUP_SHADE} />
        </g>
      ))}
      <Slab size={3} y={4} height={1.8} colours={['#fff09c', '#ffd33d', '#f2b100']} />
    </g>
  )
}
