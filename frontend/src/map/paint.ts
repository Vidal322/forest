/**
 * Logging by painting on the map: pick a tool, tap zones to paint them (tap again to take one off), then save.
 * `null` is the map as usual (no painting). The zones keep the order they were painted in, so "Tirar a última"
 * takes off the one painted last; they stay painted when the tool changes.
 */

export type PaintTool = 'watering' | 'planting' | 'sowing' | 'other'

export interface Paint {
  /** null: zones painted (e.g. from a zone's sheet) but nothing picked yet */
  tool: PaintTool | null
  zones: readonly string[]
}

export const PAINT_TOOLS: readonly PaintTool[] = ['watering', 'planting', 'sowing', 'other']

/** Start painting with these zones (none, from a tool on the map). Repeats are dropped. */
export function startPaint(tool: PaintTool | null, zones: readonly string[] = []): Paint {
  return { tool, zones: [...new Set(zones)] }
}

/** A tap on a zone: paints it, or takes it off when it already is. */
export function toggleZone(p: Paint, id: string): Paint {
  return { ...p, zones: p.zones.includes(id) ? p.zones.filter((z) => z !== id) : [...p.zones, id] }
}

/** "Tirar a última": takes off the zone painted last. */
export function takeLast(p: Paint): Paint {
  return { ...p, zones: p.zones.slice(0, -1) }
}

/** Picks (or switches) the tool; what is painted stays painted. Starts painting when there was none. */
export function chooseTool(p: Paint | null, tool: PaintTool): Paint {
  return { tool, zones: p?.zones ?? [] }
}

/** ✕: leave without saving. */
export function cancelPaint(): null {
  return null
}

/** Zones that are gone (deleted meanwhile) are dropped. */
export function keepZones(p: Paint, exists: (id: string) => boolean): Paint {
  const zones = p.zones.filter(exists)
  return zones.length === p.zones.length ? p : { ...p, zones }
}

/** Read from a link: `?tool=watering&paint=<zone id>&paint=…` (the zone page and old links open the map this way). */
export function paintFromParams(params: URLSearchParams): Paint | null {
  const tool = params.get('tool')
  const zones = params.getAll('paint')
  const known = PAINT_TOOLS.find((t) => t === tool) ?? null
  if (!known && zones.length === 0) return null
  return startPaint(known, zones)
}

/** The link that opens the map painting these zones with this tool. */
export function paintLink(tool: PaintTool | null, zones: readonly string[]): string {
  const q = new URLSearchParams()
  if (tool) q.set('tool', tool)
  for (const z of zones) q.append('paint', z)
  return `/?${q.toString()}`
}
