import { describe, expect, it } from 'vitest'
import { SYMBOLS, speciesSymbols, symbolCount } from './treeSymbols'

describe('tree symbols', () => {
  it('ten different symbols: the five tokens, then the same shapes the other way round', () => {
    expect(SYMBOLS).toHaveLength(10)
    expect(new Set(SYMBOLS.map((s) => `${s.shape}${s.color}${s.filled}`)).size).toBe(10)
    expect(SYMBOLS[0]).toEqual({ shape: 'circle', color: '#2C4A3A', filled: true })
    expect(SYMBOLS[1]).toEqual({ shape: 'circle', color: '#6E8F35', filled: false })
    expect(SYMBOLS[5]).toEqual({ shape: 'circle', color: '#2C4A3A', filled: false })
  })

  it('follows the order the species were added, whatever the list order; deleted ones come after', () => {
    const { symbol } = speciesSymbols(
      [
        { id: 'b', created_at: '2026-02-01T00:00:00Z' },
        { id: 'a', created_at: '2026-01-01T00:00:00Z' },
      ],
      ['gone'],
    )
    expect(symbol('a')).toBe(SYMBOLS[0])
    expect(symbol('b')).toBe(SYMBOLS[1])
    expect(symbol('gone')).toBe(SYMBOLS[2])
  })

  it('wraps round after ten species, the rank keeps counting', () => {
    const list = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, created_at: `2026-01-${String(i + 1).padStart(2, '0')}` }))
    const { symbol, rank } = speciesSymbols(list)
    expect(symbol('s10')).toBe(SYMBOLS[0])
    expect(rank('s10')).toBeGreaterThan(rank('s9'))
  })

  it('one symbol per tree, or per ten (rounded, at least one)', () => {
    expect(symbolCount(0, 1)).toBe(0)
    expect(symbolCount(19, 1)).toBe(19)
    expect(symbolCount(3, 10)).toBe(1)
    expect(symbolCount(125, 10)).toBe(13)
  })
})
