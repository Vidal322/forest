import { describe, expect, it } from 'vitest'
import { cancelPaint, chooseTool, keepZones, paintFromParams, paintLink, startPaint, takeLast, toggleZone } from './paint'

describe('paint state', () => {
  it('paints a tapped zone, and takes it off on a second tap', () => {
    let p = startPaint('watering')
    p = toggleZone(p, 'a')
    p = toggleZone(p, 'b')
    expect(p.zones).toEqual(['a', 'b'])
    p = toggleZone(p, 'a')
    expect(p).toEqual({ tool: 'watering', zones: ['b'] })
  })

  it('takes the last painted zone off, in the order they were painted', () => {
    let p = startPaint('watering', ['c'])
    p = toggleZone(toggleZone(p, 'a'), 'b')
    p = takeLast(p)
    expect(p.zones).toEqual(['c', 'a'])
    p = takeLast(takeLast(p))
    expect(p.zones).toEqual([])
    expect(takeLast(p).zones).toEqual([]) // nothing left: stays empty
  })

  it('keeps the painted zones when the tool changes, and starts painting from no tool', () => {
    const fromSheet = startPaint(null, ['a'])
    expect(fromSheet.tool).toBeNull()
    const water = chooseTool(fromSheet, 'watering')
    expect(water).toEqual({ tool: 'watering', zones: ['a'] })
    expect(chooseTool(toggleZone(water, 'b'), 'planting')).toEqual({ tool: 'planting', zones: ['a', 'b'] })
    expect(chooseTool(null, 'watering')).toEqual({ tool: 'watering', zones: [] })
  })

  it('cancels: back to the map with nothing painted', () => {
    expect(cancelPaint()).toBeNull()
  })

  it('drops repeats and zones that are gone', () => {
    expect(startPaint('watering', ['a', 'a', 'b']).zones).toEqual(['a', 'b'])
    const p = startPaint('watering', ['a', 'b'])
    expect(keepZones(p, (id) => id !== 'a').zones).toEqual(['b'])
    expect(keepZones(p, () => true)).toBe(p)
  })

  it('opens from a link and writes one', () => {
    const link = paintLink('watering', ['a', 'b'])
    expect(link).toBe('/?tool=watering&paint=a&paint=b')
    expect(paintFromParams(new URLSearchParams(link.slice(2)))).toEqual({ tool: 'watering', zones: ['a', 'b'] })
    expect(paintFromParams(new URLSearchParams('paint=a'))).toEqual({ tool: null, zones: ['a'] })
    expect(paintFromParams(new URLSearchParams('tool=dig'))).toBeNull()
    expect(paintFromParams(new URLSearchParams('zone=a'))).toBeNull()
  })
})
