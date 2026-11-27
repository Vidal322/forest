import { divIcon, DomEvent, latLngBounds, type LatLngBounds, type LeafletMouseEvent, type Tooltip as LeafletTooltip, type Polygon as LeafletPolygon, type Marker as LeafletMarker, type PathOptions } from 'leaflet'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Marker, Polygon, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { formatHa, zoneCode, zoneName, type Plot, type Polygon as Geom, type Zone } from '../api/plots'
import { STATUS_LABEL, zoneStatus, type ZoneStatus } from '../domain/zoneStatus'
import { DRY_COLOR, OUTLINE_COLOR, PAINT_FILL, PLOT_COLOR, STATUS_COLOR } from './colors'
import type { PaintTool } from './paint'
import { zoneMarks } from './marks'
import { outerRingLatLngs, toFramePoint, toLatLng, type FramePoint } from './frame'
import { openRing, pointInRing, ringArea } from './geometry'

const ringLatLngs = (g: Geom) => outerRingLatLngs(g.coordinates)
const corners = (g: Geom) => openRing(g.coordinates[0] ?? [])

/** Zone names only where the zone is wide enough on screen to hold one (its blob is always there). */
const LABEL_MIN_PX = 80

function widthOf(g: Geom): number {
  const xs = corners(g).map((p) => p[0])
  return Math.max(...xs) - Math.min(...xs)
}

/** Top-most corner (smallest y; leftmost on ties): where the plot's name goes, out of its zones' way. */
function topCorner(g: Geom): FramePoint {
  return corners(g).reduce((best, p) => (p[1] < best[1] || (p[1] === best[1] && p[0] < best[0]) ? p : best))
}

/** How far (screen px) around a plot name's text a tap still counts as on the name when a zone is under it. */
const NAME_SLACK_PX = 3

/** Whether a tap landed on the text of a label, not only in the thumb room padded around it. */
function onLabelText(label: HTMLElement, x: number, y: number): boolean {
  const range = document.createRange()
  range.selectNodeContents(label)
  const r = range.getBoundingClientRect()
  return x >= r.left - NAME_SLACK_PX && x <= r.right + NAME_SLACK_PX && y >= r.top - NAME_SLACK_PX && y <= r.bottom + NAME_SLACK_PX
}

/**
 * White outlines on the photo (dashed when the zone overlaps a bigger one); a dry zone is outlined and hatched in
 * marking orange, so "por regar" never rests on the blob's colour alone. The fill is see-through but still takes taps.
 */
function zoneStyle(status: ZoneStatus, selected: boolean, dashed: boolean, hatch: string, paint?: string): PathOptions {
  const dry = status === 'needs-water'
  // painted while logging: the tool's colour over the photo, a thick white outline
  if (paint) {
    return { color: OUTLINE_COLOR, weight: 3.5, opacity: 1, fillColor: paint, fillOpacity: paint === OUTLINE_COLOR ? 0.4 : 0.58, dashArray: dashed ? '5 4' : undefined, lineJoin: 'round' }
  }
  return {
    color: selected || !dry ? OUTLINE_COLOR : DRY_COLOR,
    weight: selected ? 4.5 : dry ? 3.5 : 2,
    opacity: selected ? 1 : 0.9,
    fillColor: dry ? `url(#${hatch})` : OUTLINE_COLOR,
    fillOpacity: dry ? 1 : selected ? 0.25 : 0,
    dashArray: dashed ? '5 4' : undefined,
    lineJoin: 'round',
  }
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Plots (outlines) and zones (filled by status) on the field map. */
export function FieldLayers({
  plots,
  zones,
  today,
  selectedId,
  centreSelected = false,
  selectedIds,
  painted,
  paintTool = null,
  onSelectZone,
  onSelectPlot,
  onBackgroundClick,
  interactive = true,
}: {
  plots: Plot[]
  zones: Zone[]
  today: string
  selectedId?: string | null
  /**
   * Centre the selected zone in the part of the map above the sheet (picked from a list, opened by a link).
   * Otherwise the map only moves when the zone's centre is hidden.
   */
  centreSelected?: boolean
  /** several selected zones (quick log); drawn like the selected one */
  selectedIds?: ReadonlySet<string>
  /**
   * Zones painted with a tool while logging on the map. Unlike `selectedIds` they stay in their place in the stack, so
   * a small zone inside a painted big one still wins a tap there. Set (even empty) while painting.
   */
  painted?: ReadonlySet<string>
  /** the tool they are painted with (its colour); null: none picked yet */
  paintTool?: PaintTool | null
  onSelectZone?: (z: Zone) => void
  /** A tap on a plot's name (on the map, to open the plot's page). */
  onSelectPlot?: (p: Plot) => void
  /** A tap on the map outside any zone (e.g. to close the zone's sheet). */
  onBackgroundClick?: () => void
  /** false while drawing: taps must land on the map, not open a zone. */
  interactive?: boolean
}) {
  const map = useMap()
  const [zoom, setZoom] = useState(() => map.getZoom())
  useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
    click: () => onBackgroundClick?.(),
  })
  const scale = 2 ** zoom // screen px per frame unit

  // Bigger zones first, so a small zone inside (or overlapping) a big one stays on top and tappable.
  const ordered = useMemo(
    () => [...zones].sort((a, b) => ringArea(corners(b.geom)) - ringArea(corners(a.geom)) || a.id.localeCompare(b.id)),
    [zones],
  )

  const marks = useMemo(() => zoneMarks(zones), [zones])
  const paintColor = paintTool && paintTool !== 'other' ? PAINT_FILL[paintTool] : OUTLINE_COLOR
  // the hatching's pattern, unique per map (the log page and the map page each have one)
  const hatch = `dry-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const layerRefs = useRef(new Map<string, LeafletPolygon>())
  const selected = zones.find((z) => z.id === selectedId)
  // selected zones on top, so their white outline isn't hidden under a neighbour
  const selectionKey = [...(selectedIds ?? [])].sort().join(',')
  useEffect(() => {
    for (const id of selectionKey ? selectionKey.split(',') : []) layerRefs.current.get(id)?.bringToFront()
  }, [selectionKey, zones])
  // The pan limits (FieldMap's maxBounds) while a selection has widened them, to put back afterwards.
  const ownBounds = useRef<LatLngBounds | null>(null)
  useEffect(() => {
    if (selected || !ownBounds.current) return
    map.setMaxBounds(ownBounds.current) // springs back inside the field
    ownBounds.current = null
  }, [selected, map])
  useEffect(() => {
    if (!selected) return
    layerRefs.current.get(selected.id)?.bringToFront()
    // keep the zone visible above the sheet that covers the bottom of the screen
    const size = map.getSize()
    if (size.x === 0 || size.y === 0) return
    const sheet = size.x < 900 ? Math.round(size.y * 0.6) : 0
    const c = corners(selected.geom)
    const center = toLatLng([c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length])
    const at = map.latLngToContainerPoint(center)
    const visible = at.x >= 20 && at.x <= size.x - 20 && at.y >= 20 && at.y <= size.y - sheet - 20
    if (!centreSelected && visible) return
    // the map's centre that puts the zone in the middle of the strip above the sheet
    const zoom = map.getZoom()
    const target = map.unproject(map.project(center, zoom).add([0, sheet / 2]), zoom)
    // A zone near the bottom edge needs the view to go past the pan limits: widen them while it is selected.
    const half = size.divideBy(2)
    const p = map.project(target, zoom)
    const view = latLngBounds(map.unproject(p.subtract(half), zoom), map.unproject(p.add(half), zoom))
    // FieldMap always passes a LatLngBounds
    const limits = ownBounds.current ?? (map.options.maxBounds as LatLngBounds | undefined) ?? null
    if (limits) {
      ownBounds.current = limits
      // a copy: extend() changes the bounds in place, and FieldMap's must stay as they are
      map.setMaxBounds(latLngBounds(limits.getSouthWest(), limits.getNorthEast()).extend(view))
    }
    map.setView(target, zoom, { animate: !prefersReducedMotion() })
    // only when the selection changes, not on every edit of the zone
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, map])

  // While painting, the zone painted last stays in sight: the sheet under the map grows (and the map shrinks) as the
  // first zone is painted, and a zone near the bottom would end up out of view.
  const lastPainted = painted ? [...painted].pop() : undefined
  useEffect(() => {
    const z = lastPainted && zones.find((x) => x.id === lastPainted)
    if (!z) return
    const c = corners(z.geom)
    const centre = toLatLng([c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length])
    const show = () => {
      const size = map.getSize()
      if (size.x > 0 && size.y > 0) map.panInside(centre, { padding: [48, 48], animate: !prefersReducedMotion() })
    }
    show()
    // the map's new size comes a moment later
    map.on('resize', show)
    const stop = setTimeout(() => map.off('resize', show), 1000)
    return () => {
      clearTimeout(stop)
      map.off('resize', show)
    }
    // only when another zone is painted, not on every refresh of the zones
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPainted, map])

  // The plot's name has thumb room padded around it, over whatever zone lies under the name.
  // A tap in that room (not on the text) goes to the zone drawn there, if any: zones are what
  // people tap most, and one right next to the name must still open.
  const zoneUnderTap = (e: LeafletMouseEvent): Zone | undefined => {
    const ev = e.originalEvent
    // the target is the label (a Leaflet tooltip); its element holds the name
    const label = (e.target as LeafletTooltip).getElement?.()
    if (!onSelectZone || !ev || !label || onLabelText(label, ev.clientX, ev.clientY)) return undefined
    const at = toFramePoint(map.mouseEventToLatLng(ev))
    const hits = ordered.filter((z) => pointInRing(at, corners(z.geom)))
    // drawn on top: a selected zone, else the last (smallest) one
    return hits.findLast((z) => z.id === selectedId || selectedIds?.has(z.id)) ?? hits[hits.length - 1]
  }

  return (
    <>
      {plots.map((p) => {
        const tappable = interactive && onSelectPlot !== undefined
        return (
          <Polygon
            key={p.id}
            positions={ringLatLngs(p.geom)}
            interactive={false}
            pathOptions={{ color: PLOT_COLOR, weight: 2.5, opacity: 0.95, dashArray: '1 7', lineCap: 'round', fill: false }}
          >
            <Tooltip
              // `interactive` is read by Leaflet only once: remount when it changes
              key={String(tappable)}
              permanent
              interactive={tappable}
              direction="right"
              offset={[6, 14]}
              position={toLatLng(topCorner(p.geom))}
              className={`map-label map-label--plot${tappable ? ' map-label--link' : ''}`}
              eventHandlers={
                tappable
                  ? {
                      click: (e) => {
                        DomEvent.stopPropagation(e) // not a background tap
                        const zone = zoneUnderTap(e)
                        if (zone) onSelectZone!(zone)
                        else onSelectPlot(p)
                      },
                    }
                  : undefined
              }
            >
              <span className="place">{p.name}</span>
              {p.area_ha !== null ? `, ${formatHa(p.area_ha)}` : ''}
            </Tooltip>
          </Polygon>
        )
      })}
      {ordered.map((z) => {
        const status = zoneStatus(z, today)
        const isSelected = z.id === selectedId || Boolean(selectedIds?.has(z.id))
        return (
          <Polygon
            // `interactive` is read by Leaflet only once: remount when it changes
            key={`${z.id}:${interactive}`}
            ref={(layer) => {
              if (layer) layerRefs.current.set(z.id, layer)
              else layerRefs.current.delete(z.id)
            }}
            // the id lets a test find one zone's outline among the others
            className={`map-zone map-zone--${z.id}`}
            positions={ringLatLngs(z.geom)}
            pathOptions={zoneStyle(status, isSelected, marks.get(z.id)?.dashed ?? false, hatch, painted?.has(z.id) ? paintColor : undefined)}
            interactive={interactive}
            eventHandlers={
              onSelectZone
                ? {
                    click: (e) => {
                      DomEvent.stopPropagation(e) // not a background tap
                      onSelectZone(z)
                    },
                  }
                : undefined
            }
          />
        )
      })}
      {/* the blobs after the outlines, so every zone's code sits above every outline */}
      {ordered.map((z) => {
        const mark = marks.get(z.id)
        if (!mark) return null
        return (
          <ZoneBlob
            key={`${z.id}:${interactive}`}
            zone={z}
            at={toLatLng(mark.at)}
            status={zoneStatus(z, today)}
            named={Boolean(z.label) && widthOf(z.geom) * scale >= LABEL_MIN_PX}
            selected={z.id === selectedId || Boolean(selectedIds?.has(z.id))}
            painted={painted ? painted.has(z.id) : undefined}
            paintTool={paintTool}
            interactive={interactive}
            onSelect={onSelectZone}
          />
        )
      })}
      <HatchPattern id={hatch} />
    </>
  )
}

/** The dry zones' hatching, an SVG pattern in screen pixels (Leaflet draws paths in screen pixels too). */
function HatchPattern({ id }: { id: string }) {
  return (
    <svg className="map-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">
          <path d="M0 0V10" stroke={DRY_COLOR} strokeWidth="3" strokeOpacity="0.85" />
        </pattern>
      </defs>
    </svg>
  )
}

/**
 * A zone's code in a paint blob coloured by its status, its name under it in Alegreya italic with a dark halo.
 * Fixed size on screen, so it reads at every zoom; 44 px to tap; a button for the keyboard and screen readers.
 */
function ZoneBlob({
  zone,
  at,
  status,
  named,
  selected,
  painted,
  paintTool,
  interactive,
  onSelect,
}: {
  zone: Zone
  at: ReturnType<typeof toLatLng>
  status: ZoneStatus
  named: boolean
  selected: boolean
  /** while painting: whether this zone is painted (undefined when not painting) */
  painted: boolean | undefined
  paintTool: PaintTool | null
  interactive: boolean
  onSelect?: (z: Zone) => void
}) {
  const code = zoneCode(zone)
  const name = zoneName(zone)
  const icon = useMemo(
    () =>
      divIcon({
        className: `zone-blob zone-blob--${status}${zone.code ? '' : ' zone-blob--new'}${selected ? ' is-selected' : ''}${
          painted ? ` is-painted is-painted--${paintTool ?? 'none'}` : ''
        }`,
        html:
          `<i style="--paint:${STATUS_COLOR[status]}" aria-hidden="true">${escape(code)}</i> ` +
          (named ? `<span class="zone-blob__name" aria-hidden="true">${escape(name)}</span>` : ''),
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      }),
    [status, selected, code, name, named, zone.code, painted, paintTool],
  )
  // what screen readers hear, whether the name shows or not: "Z1 Clareira, por regar". Leaflet keeps a divIcon's
  // element across icon changes and sets nothing on it: kept current here.
  const label = `${code} ${name}, ${STATUS_LABEL[status].toLowerCase()}`
  const marker = useRef<LeafletMarker>(null)
  useEffect(() => {
    const el = marker.current?.getElement()
    el?.setAttribute('aria-label', label)
    // while painting, a blob is a toggle: painted or not
    if (painted === undefined) el?.removeAttribute('aria-pressed')
    else el?.setAttribute('aria-pressed', String(painted))
  }, [label, icon, painted])
  return (
    <Marker
      ref={marker}
      position={at}
      icon={icon}
      interactive={interactive}
      keyboard={interactive}
      zIndexOffset={selected ? 500 : 0}
      eventHandlers={
        onSelect
          ? {
              click: (e) => {
                DomEvent.stopPropagation(e) // not a background tap
                onSelect(zone)
              },
              // Leaflet makes the blob a focusable button but gives it no keys: Enter and Space open the zone
              keydown: (e) => {
                const key = (e.originalEvent as KeyboardEvent).key
                if (key !== 'Enter' && key !== ' ') return
                DomEvent.preventDefault(e.originalEvent)
                onSelect(zone)
              },
            }
          : undefined
      }
    />
  )
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}
