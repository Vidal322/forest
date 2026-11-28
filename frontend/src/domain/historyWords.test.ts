import { describe, expect, it } from 'vitest'
import type { Activity } from '../api/activities'
import { amount, entrySentence, joinAnd, statusSentence } from './historyWords'
import { zoneStatus, type ZoneState } from './zoneStatus'

const here = 'z-here'
const names: Record<string, string> = { 'z-a': 'Encosta norte', 'z-b': 'Ninhos feitos', 'z-c': 'Alto' }
const species: Record<string, string> = { s1: 'sobreiro', s2: 'castanheiro' }
const text = (a: Pick<Activity, 'type' | 'zones' | 'species'>) =>
  entrySentence(a, here, (id) => names[id], (id) => species[id] ?? 'uma espécie apagada')
    .map((p) => (p.place ? `[${p.text}]` : p.text))
    .join('')
const zone = (zone_id: string, quantity: number | null = null, unit: Activity['zones'][number]['unit'] = null) => ({ zone_id, quantity, unit })

describe('entrySentence', () => {
  it('a watering, alone or with other zones (their names as places), with litres', () => {
    expect(text({ type: 'watering', zones: [zone(here)], species: [] })).toBe('Regada')
    expect(text({ type: 'watering', zones: [zone(here), zone('z-a')], species: [] })).toBe('Regada com [Encosta norte]')
    expect(text({ type: 'watering', zones: [zone('z-b'), zone(here), zone('z-a')], species: [] })).toBe('Regada com [Ninhos feitos] e [Encosta norte]')
    expect(text({ type: 'watering', zones: [zone(here, 40, 'litres'), zone('z-a', 10, 'litres')], species: [] })).toBe(
      'Regada com [Encosta norte], 40 litros',
    )
    expect(text({ type: 'watering', zones: [zone(here, 1, 'litres')], species: [] })).toBe('Regada, 1 litro')
  })

  it('a planting: the trees of this zone, and the species with their counts', () => {
    const species = [
      { species_id: 's1', quantity: null, unit: null, notes: null },
      { species_id: 's2', quantity: null, unit: null, notes: null },
    ]
    expect(text({ type: 'planting', zones: [zone(here, 30, 'trees')], species })).toBe('30 árvores plantadas: sobreiro e castanheiro')
    expect(text({ type: 'planting', zones: [zone(here, 1, 'trees')], species: [] })).toBe('1 árvore plantada')
    expect(text({ type: 'planting', zones: [zone(here)], species: [{ ...species[0]!, quantity: 20, unit: 'trees' }] })).toBe('Plantada: sobreiro (20)')
  })

  it('a planting names the species in the tree legend order, not the order they came in', () => {
    // sobreiro was added first (rank 0), castanheiro after; the activity lists castanheiro first
    const rank = (id: string) => ({ s1: 0, s2: 1 })[id] ?? 2
    const a: Pick<Activity, 'type' | 'zones' | 'species'> = {
      type: 'planting',
      zones: [zone(here, 30, 'trees')],
      species: [
        { species_id: 's2', quantity: 10, unit: 'trees', notes: null },
        { species_id: 's1', quantity: 20, unit: 'trees', notes: null },
      ],
    }
    const said = entrySentence(a, here, (id) => names[id], (id) => species[id] ?? 'uma espécie apagada', rank)
      .map((p) => p.text)
      .join('')
    expect(said).toBe('30 árvores plantadas: sobreiro (20) e castanheiro (10)')
    expect(a.species[0]!.species_id).toBe('s2') // the activity itself is left as it was
  })

  it('a sowing in covas or seeds, an adubação, another activity', () => {
    expect(text({ type: 'sowing', zones: [zone(here, 100, 'holes')], species: [] })).toBe('100 covas semeadas')
    expect(text({ type: 'sowing', zones: [zone(here, 1, 'seeds')], species: [] })).toBe('1 semente semeada')
    expect(text({ type: 'sowing', zones: [zone(here)], species: [{ species_id: 'gone', quantity: null, unit: null, notes: null }] })).toBe(
      'Semeada: uma espécie apagada',
    )
    expect(text({ type: 'fertilizing', zones: [zone(here, 2.5, 'kg')], species: [] })).toBe('Adubada, 2,5 kg')
    expect(text({ type: 'other', zones: [zone(here)], species: [] })).toBe('Outra atividade')
  })

  it('names deleted zones by count, and counts the others when there are many', () => {
    expect(text({ type: 'watering', zones: [zone(here), zone('z-a'), zone('z-gone')], species: [] })).toBe('Regada com [Encosta norte] e uma zona apagada')
    expect(text({ type: 'watering', zones: [zone(here), zone('z-x'), zone('z-y')], species: [] })).toBe('Regada com 2 zonas apagadas')
    expect(text({ type: 'sowing', zones: [zone(here, 5, 'holes'), zone('z-a'), zone('z-b'), zone('z-c'), zone('z-d')], species: [] })).toBe(
      '5 covas semeadas com mais 4 zonas',
    )
  })

  it('helpers', () => {
    expect(joinAnd(['a'])).toBe('a')
    expect(joinAnd(['a', 'b', 'c'])).toBe('a, b e c')
    expect(amount(1, 'holes')).toBe('1 cova')
    expect(amount(3, 'kg')).toBe('3 kg')
  })
})

describe('statusSentence', () => {
  const today = '2026-11-28'
  const base: ZoneState = { kind: 'cultivation', last_sown_on: null, last_planted_on: null, last_watered_on: null, current_interval_days: 14 }
  const say = (z: Partial<ZoneState>) => {
    const s = { ...base, ...z }
    const { lead, rest } = statusSentence(s, zoneStatus(s, today), today)
    return `${lead} ${rest}`
  }

  it('says every status in a sentence', () => {
    expect(say({ last_watered_on: '2026-11-08' })).toBe('Sem rega há 20 dias. Nesta altura do ano, rega-se de 14 em 14 dias.')
    expect(say({ last_watered_on: '2026-11-27' })).toBe('Regada ontem. Precisa de rega daqui a 13 dias.')
    expect(say({ last_watered_on: '2026-11-28', current_interval_days: 1 })).toBe('Regada hoje. Precisa de rega amanhã.')
    expect(say({ last_planted_on: '2026-11-18' })).toBe('Plantada há 10 dias. Precisa de rega daqui a 4 dias.')
    expect(say({ last_sown_on: '2026-11-02', current_interval_days: 30 })).toBe('Semeada a 2 nov. Precisa de rega daqui a 4 dias.')
    expect(say({})).toBe('Sem nada. Ainda não semeaste nem plantaste aqui.')
    expect(say({ kind: 'path' })).toBe('É um caminho. Não precisa de rega.')
    expect(say({ kind: 'other' })).toBe('Não é zona de cultivo. Não precisa de rega.')
    expect(say({ last_watered_on: '2026-11-27', current_interval_days: 1 })).toBe('Sem rega há 1 dia. Nesta altura do ano, rega-se todos os dias.')
  })
})
