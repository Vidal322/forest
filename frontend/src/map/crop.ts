import type { FramePoint } from './frame'

/** Width over height of the crop (the box it fills has the same ratio, see .zone-photo). */
export const CROP_RATIO = 390 / 220

/** The part of the field photo around one zone (with room around it), in frame units, at CROP_RATIO. */
export function cropBox(r: readonly FramePoint[]): { x: number; y: number; w: number; h: number } {
  const xs = r.map((p) => p[0])
  const ys = r.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  let w = Math.max(x1 - x0, 1) * 1.7
  let h = Math.max(y1 - y0, 1) * 1.7
  if (w / h < CROP_RATIO) w = h * CROP_RATIO
  else h = w / CROP_RATIO
  return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h }
}
