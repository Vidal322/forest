import { describe, expect, it } from 'vitest'
import type { Zone } from '../api/plots'
import { testZone } from '../test/fixtures'
import type { FramePoint } from './frame'
import { pointInRing, ringsOverlap } from './geometry'
import { roomiestSpot, zoneMarks } from './marks'

const box = (x: number, y: number, w: number, h: number): FramePoint[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const zone = (id: string, ring: FramePoint[]): Zone => ({
  ...testZone,
  id,
  geom: { type: 'Polygon', coordinates: [[...ring, ring[0]!].map((p) => [p[0], p[1]] as [number, number])] },
})

describe('ringsOverlap', () => {
  it('sees crossing, nested and identical shapes as overlapping', () => {
    expect(ringsOverlap(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true)
    expect(ringsOverlap(box(0, 0, 10, 10), box(2, 2, 3, 3))).toBe(true)
    expect(ringsOverlap(box(2, 2, 3, 3), box(0, 0, 10, 10))).toBe(true)
    expect(ringsOverlap(box(0, 0, 10, 10), box(0, 0, 10, 10))).toBe(true)
  })
  it('does not count neighbours that only touch, or shapes apart', () => {
    expect(ringsOverlap(box(0, 0, 10, 10), box(10, 0, 10, 10))).toBe(false)
    expect(ringsOverlap(box(0, 0, 10, 10), box(10, 10, 5, 5))).toBe(false)
    expect(ringsOverlap(box(0, 0, 10, 10), box(30, 30, 5, 5))).toBe(false)
  })
})

describe('zone marks', () => {
  it('puts a plain zone’s blob in its middle', () => {
    expect(roomiestSpot(box(0, 0, 100, 60), [])).toEqual([50, 30])
  })

  it('keeps a big zone’s blob off the smaller zone inside it, which gets a dashed outline', () => {
    const big = zone('a', box(0, 0, 100, 100))
    const small = zone('b', box(30, 30, 40, 40)) // right in the middle
    const marks = zoneMarks([big, small])
    const bigAt = marks.get('a')!.at
    expect(pointInRing(bigAt, box(0, 0, 100, 100))).toBe(true)
    expect(pointInRing(bigAt, box(30, 30, 40, 40))).toBe(false)
    expect(marks.get('b')!.at).toEqual([50, 50])
    expect(marks.get('a')!.dashed).toBe(false)
    expect(marks.get('b')!.dashed).toBe(true)
  })

  it('leaves neighbours solid', () => {
    const marks = zoneMarks([zone('a', box(0, 0, 50, 50)), zone('b', box(50, 0, 50, 50))])
    expect([marks.get('a')!.dashed, marks.get('b')!.dashed]).toEqual([false, false])
  })
})
