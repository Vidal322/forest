import { latLngBounds } from 'leaflet'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-leaflet'
import type { Polygon } from '../api/plots'
import { outerRingLatLngs } from './frame'

/** Room kept clear around the fitted shapes for what sits over the map (plot switcher and banner, buttons). */
const PAD_TOP_LEFT: [number, number] = [16, 150]
const PAD_BOTTOM_RIGHT: [number, number] = [16, 72]

/**
 * Fits the map to `shapes` (a plot, or every plot) each time `request` changes to a new number above 0, after the
 * map's own first fit to the whole photo. Nothing to fit (no plots yet): the map stays as it is.
 */
export function FitTo({ shapes, request }: { shapes: Polygon[]; request: number }) {
  const map = useMap()
  // the shapes at the time of the request, not on every edit
  const latest = useRef(shapes)
  useEffect(() => {
    latest.current = shapes
  })
  useEffect(() => {
    if (request === 0) return
    // a frame later: FieldMap's fit to the whole photo (an effect of the parent, run after this one) goes first
    const id = requestAnimationFrame(() => {
      const points = latest.current.flatMap((g) => outerRingLatLngs(g.coordinates))
      const size = map.getSize()
      if (points.length === 0 || size.x === 0 || size.y === 0) return
      map.fitBounds(latLngBounds(points), {
        paddingTopLeft: PAD_TOP_LEFT,
        paddingBottomRight: PAD_BOTTOM_RIGHT,
        animate: !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
      })
    })
    return () => cancelAnimationFrame(id)
  }, [request, map])
  return null
}
