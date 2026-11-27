import type { Zone } from '../api/plots'
import type { FramePoint } from './frame'
import { centroid, distToRing, openRing, pointInRing, ringArea, ringsOverlap } from './geometry'

/** Where a zone's paint blob (its code) goes on the map, and how its outline is drawn. */
export interface ZoneMark {
  at: FramePoint
  /** the zone overlaps a bigger one: its outline is dashed */
  dashed: boolean
}

const corners = (z: Zone) => openRing(z.geom.coordinates[0] ?? [])

/** How many sample points per side when looking for the roomiest spot in a zone. */
const GRID = 24

/**
 * The spot inside `ring` furthest from its edges and from the shapes drawn over it (`over`), so the blob stays
 * on its own zone and clear of the smaller zones inside it. Falls back to the centre when no spot is free.
 */
export function roomiestSpot(ring: readonly FramePoint[], over: readonly (readonly FramePoint[])[]): FramePoint {
  const c = centroid(ring)
  if (ring.length < 3) return c
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const room = (p: FramePoint) => {
    if (!pointInRing(p, ring) || over.some((o) => pointInRing(p, o))) return -1
    return Math.min(distToRing(p, ring), ...over.map((o) => distToRing(p, o)))
  }
  let best: FramePoint = c
  // the centre wins ties: a plain zone keeps its blob in the middle
  let bestRoom = room(c)
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      const p: FramePoint = [x0 + ((x1 - x0) * (i + 0.5)) / (GRID + 1), y0 + ((y1 - y0) * (j + 0.5)) / (GRID + 1)]
      const r = room(p)
      // a clearly roomier spot (5 % better) moves the blob off the centre
      if (r > bestRoom * 1.05 + 1e-9) {
        best = p
        bestRoom = r
      }
    }
  }
  return best
}

/**
 * Every zone's blob spot and outline style. Smaller zones are drawn on top of bigger ones (FieldLayers), so a big
 * zone's blob keeps clear of the smaller zones overlapping it, and a zone overlapping a bigger one gets a dashed outline.
 */
export function zoneMarks(zones: readonly Zone[]): Map<string, ZoneMark> {
  const shapes = zones.map((z) => ({ z, ring: corners(z), area: ringArea(corners(z)) }))
  const out = new Map<string, ZoneMark>()
  for (const s of shapes) {
    const others = shapes.filter((o) => o.z.id !== s.z.id && ringsOverlap(s.ring, o.ring))
    const smaller = others.filter((o) => o.area < s.area || (o.area === s.area && o.z.id > s.z.id))
    out.set(s.z.id, {
      at: roomiestSpot(
        s.ring,
        smaller.map((o) => o.ring),
      ),
      dashed: others.length > smaller.length,
    })
  }
  return out
}
