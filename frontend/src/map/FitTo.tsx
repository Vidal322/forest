import { latLngBounds } from 'leaflet'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-leaflet'
import type { Polygon } from '../api/plots'
import { outerRingLatLngs } from './frame'

/** Room kept clear around the fitted shapes for what sits over the map (plot switcher and banner, buttons). */
const PAD = { topLeft: [16, 150], bottomRight: [16, 72] } as const

type Pad = { readonly topLeft: readonly [number, number]; readonly bottomRight: readonly [number, number] }
type Pads = { phone: Pad; wide: Pad }

/**
 * Fits the map to `shapes` (a plot, or every plot) each time `request` changes to a new number above 0, after the
 * map's own first fit to the whole photo. Nothing to fit (no plots yet): the map stays as it is. `pad` is the room
 * kept clear, on a phone and on a wide screen (900 px and up), when something else covers part of the map (a
 * function is read at fit time, after the map's box has settled); `animate` false jumps there (under a sheet that
 * just opened).
 */
export function FitTo({
  shapes,
  request,
  pad,
  animate = true,
}: {
  shapes: Polygon[]
  request: number
  pad?: Pads | (() => Pads)
  animate?: boolean
}) {
  const map = useMap()
  // the shapes at the time of the request, not on every edit
  const latest = useRef({ shapes, pad })
  useEffect(() => {
    latest.current = { shapes, pad }
  })
  useEffect(() => {
    if (request === 0) return
    // a frame later: FieldMap's fit to the whole photo (an effect of the parent, run after this one) goes first
    const id = requestAnimationFrame(() => {
      const points = latest.current.shapes.flatMap((g) => outerRingLatLngs(g.coordinates))
      // the map's box may just have changed (a sheet came or went)
      map.invalidateSize({ pan: false })
      const size = map.getSize()
      if (points.length === 0 || size.x === 0 || size.y === 0) return
      const pads = latest.current.pad
      const given = typeof pads === 'function' ? pads() : pads
      const p = given ? (window.matchMedia?.('(min-width: 900px)').matches ? given.wide : given.phone) : PAD
      map.fitBounds(latLngBounds(points), {
        paddingTopLeft: [...p.topLeft],
        paddingBottomRight: [...p.bottomRight],
        animate: animate && !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
      })
    })
    return () => cancelAnimationFrame(id)
  }, [request, map, animate])
  return null
}
