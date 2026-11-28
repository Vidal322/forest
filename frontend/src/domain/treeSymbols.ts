/** The zone page's tree symbols (docs/backlog.md, "Redesign Pintar", tree-symbol tokens). */

export type Shape = 'circle' | 'square' | 'triangle'

export interface TreeSymbol {
  shape: Shape
  color: string
  /** filled, or drawn as a thick outline (a ring) */
  filled: boolean
}

// filled circle, ring, filled square, ring square, filled triangle; then the same five the other way round
const FIRST: TreeSymbol[] = [
  { shape: 'circle', color: '#2C4A3A', filled: true },
  { shape: 'circle', color: '#6E8F35', filled: false },
  { shape: 'square', color: '#8A6A16', filled: true },
  { shape: 'square', color: '#1F64B8', filled: false },
  { shape: 'triangle', color: '#4F5A53', filled: true },
]
export const SYMBOLS: readonly TreeSymbol[] = [...FIRST, ...FIRST.map((s) => ({ ...s, filled: !s.filled }))]

/** Dead trees: the species' shape crossed out in rust. */
export const DEAD_COLOR = '#A9461D'

/** Over this many trees in a zone, one symbol stands for SCALE trees. */
export const MANY_TREES = 100
export const SCALE = 10

/**
 * The species in the order they were added (oldest first): `rank` gives a species' place, `symbol` its symbol, so a
 * species looks the same in every zone. Species not in the list (deleted since) come after, in the order given.
 */
export function speciesSymbols(
  species: readonly { id: string; created_at: string }[],
  extra: readonly string[] = [],
): { rank: (id: string) => number; symbol: (id: string) => TreeSymbol } {
  const order = [...species].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).map((s) => s.id)
  for (const id of extra) if (!order.includes(id)) order.push(id)
  const rank = (id: string) => Math.max(0, order.indexOf(id))
  return { rank, symbol: (id) => SYMBOLS[rank(id) % SYMBOLS.length]! }
}

/** How many symbols stand for `n` trees at `per` trees a symbol: at least one when there is any tree. */
export function symbolCount(n: number, per: number): number {
  if (n <= 0) return 0
  return Math.max(1, Math.round(n / per))
}
