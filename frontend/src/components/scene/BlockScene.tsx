import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'

import { Cube, Pancake } from './blocks'
import { layout, type Block, type Kind } from './layout'
import { FACES } from './textures'

/*
 * The block terraces along the bottom of the guest page. Purely decoration: clicking a
 * block makes it react, and nothing else on the page depends on it.
 */
const CRUMBS: Record<Kind, string[]> = {
  grass: ['#6faa3c', '#8a5a33', '#82c04a'],
  bench: ['#c9975a', '#8d5f2f', '#d8d8d2'],
  pancake: ['#fbd084', '#a8501a', '#ffd33d'],
}
const PETALS = ['#ff7d6e', '#ffd33d', '#c9a2ff', '#ffffff']
/** Wheat over milk, sugar and egg: what the crafting grid fills with. */
const RECIPE = ['#e8f0ff', '#e8f0ff', '#e8f0ff', '#f0c060', '#fff3d0', '#f0c060', '#d9a441', '#d9a441', '#d9a441']

const subscribe = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}
const pageWidth = () => document.documentElement.clientWidth || 800
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Moves an element, unless the visitor asked for less motion or the browser cannot. */
function animate(node: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (reducedMotion() || !node.animate) return null
  return node.animate(frames, { easing: 'ease-out', ...options })
}

/** Throws a handful of little squares out of the block that was clicked. */
function burst(layer: SVGGElement, x: number, y: number, w: number, colours: string[]) {
  if (reducedMotion()) return
  for (let i = 0; i < 14; i++) {
    const bit = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    const attrs = { x, y, width: w / 6, height: w / 6, fill: colours[i % colours.length] ?? '' }
    for (const [name, value] of Object.entries(attrs)) bit.setAttribute(name, String(value))
    layer.append(bit)
    const dx = (Math.random() - 0.5) * w * 4
    const up = -w * (0.6 + Math.random() * 1.4)
    const flight = animate(bit, [
      { transform: 'translate(0, 0)', opacity: 1 },
      { transform: `translate(${dx * 0.6}px, ${up}px)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${dx}px, ${w}px)`, opacity: 0 },
    ], { duration: 800 })
    if (flight) flight.onfinish = () => bit.remove()
    else bit.remove()
  }
}

const randomPetal = () => PETALS[Math.floor(Math.random() * PETALS.length)] ?? '#ffd33d'

function Flower({ block, w, colour }: { block: Block; w: number; colour: string }) {
  const u = w / 12
  const pixel = (dx: number, dy: number, fill: string, width = 1, height = 1) => (
    <rect x={block.x + dx * u} y={block.y + w / 2 + dy * u} width={width * u} height={height * u} fill={fill} />
  )
  return (
    <g data-flower>
      {pixel(-0.5, -4, '#3f7a24', 1, 4)}
      {pixel(-1.5, -7, colour, 3, 3)}
      {pixel(-0.5, -6, '#f2b100')}
    </g>
  )
}

/** The 3x3 grid above a workbench, turning its ingredients into a pancake stack. */
function Crafting({ block, w, width }: { block: Block; w: number; width: number }) {
  const c = Math.max(17, w * 0.42)
  const top = block.y - c * 4
  const left = Math.max(4, Math.min(block.x - c * 3.2, width - c * 6.4 - 4))
  return (
    <g className="pointer-events-none" data-crafting>
      <rect x={left} y={top} width={c * 6.4} height={c * 3.6} rx="6" fill="#2a1d11" stroke="#c9975a" />
      {RECIPE.map((fill, i) => {
        const x = left + c * 0.3 + (i % 3) * c
        const y = top + c * 0.3 + Math.floor(i / 3) * c
        return (
          <g key={i}>
            <rect x={x} y={y} width={c * 0.9} height={c * 0.9} fill="#4a331c" />
            <rect x={x + c * 0.2} y={y + c * 0.2} width={c * 0.5} height={c * 0.5} fill={fill} />
          </g>
        )
      })}
      <text x={left + c * 3.75} y={top + c * 2.1} fill="#f8eeda" fontSize={c * 0.8}>→</text>
      <Pancake x={left + c * 5.35} y={top + c * 1.15} w={c * 0.75} />
    </g>
  )
}

export function BlockScene() {
  const width = useSyncExternalStore(subscribe, pageWidth)
  const { w, height, floorTop, blocks } = layout(width)
  const [flowers, setFlowers] = useState<Record<string, string>>({})
  const [crafting, setCrafting] = useState<{ key: string; turn: number } | null>(null)
  const crumbs = useRef<SVGGElement>(null)
  const bench = blocks.find((block) => block.key === crafting?.key)

  // The grid closes itself; clicking a workbench again restarts the wait.
  useEffect(() => {
    if (!crafting) return
    const timer = window.setTimeout(() => setCrafting(null), 2200)
    return () => window.clearTimeout(timer)
  }, [crafting])

  function act(block: Block, event: MouseEvent<SVGGElement>) {
    const { kind, key, x, y } = block
    if (crumbs.current) burst(crumbs.current, x, y + w / 2, w, CRUMBS[kind])
    const hop = kind === 'pancake' ? -w * 1.1 : -w * 0.2
    animate(event.currentTarget, [
      { transform: 'translateY(0)' },
      { transform: `translateY(${hop}px)`, offset: 0.45 },
      { transform: 'translateY(0)' },
    ], { duration: kind === 'pancake' ? 600 : 250 })
    if (kind === 'bench') setCrafting((open) => ({ key, turn: (open?.turn ?? 0) + 1 }))
    if (kind === 'grass' && !block.covered) {
      const colour = randomPetal()
      setFlowers((grown) => ({ [key]: colour, ...grown }))
    }
  }

  // Floor lines run through the same grid points the blocks stand on.
  const reach = Math.ceil(width / w / 2) * 2 + 16
  const floor = Array.from({ length: reach + 1 }, (_, i) => width / 2 + (i * 2 - reach) * w)

  return (
    <svg className="mt-auto block w-full overflow-visible" height={height} aria-hidden="true">
      <g className="stroke-grid" fill="none">
        {floor.map((x) => (
          <path key={x} d={`M${x} ${floorTop}l${w * 12} ${w * 6}M${x} ${floorTop}l${-w * 12} ${w * 6}`} />
        ))}
      </g>
      {blocks.map((block) => (
        <g
          key={block.key}
          className="cursor-pointer hover:brightness-115"
          data-kind={block.kind}
          onClick={(event) => act(block, event)}
        >
          {block.kind === 'pancake' ? (
            <Pancake x={block.x} y={block.y} w={w} />
          ) : (
            <Cube faces={FACES[block.kind]} x={block.x} y={block.y} w={w} />
          )}
          {flowers[block.key] && <Flower block={block} w={w} colour={flowers[block.key] ?? ''} />}
        </g>
      ))}
      <g ref={crumbs} className="pointer-events-none" />
      {bench && <Crafting block={bench} w={w} width={width} />}
    </svg>
  )
}
