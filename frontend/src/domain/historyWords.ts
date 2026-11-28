import type { Activity, QuantityUnit } from '../api/activities'
import { daysDry, type ZoneState, type ZoneStatus } from './zoneStatus'
import { days, whenDay } from './dates'
import { formatNumber } from './numbers'

/** A piece of a sentence; `place` marks a zone's name (set in Alegreya italic). */
export interface Part {
  text: string
  place?: boolean
}

const ONE: Record<QuantityUnit, string> = { holes: 'cova', seeds: 'semente', trees: 'árvore', litres: 'litro', kg: 'kg' }
const MANY: Record<QuantityUnit, string> = { holes: 'covas', seeds: 'sementes', trees: 'árvores', litres: 'litros', kg: 'kg' }

/** "1 litro", "40 litros", "2,5 kg". */
export function amount(n: number, unit: QuantityUnit): string {
  return `${formatNumber(n)} ${n === 1 ? ONE[unit] : MANY[unit]}`
}

/** "a", "a e b", "a, b e c". */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

/** Parts joined like joinAnd, keeping each part's own style. */
function joinParts(items: Part[]): Part[] {
  return items.flatMap((p, i) => (i === 0 ? [p] : [{ text: i === items.length - 1 ? ' e ' : ', ' }, p]))
}

/**
 * One history entry of a zone in a plain sentence: "Regada com Encosta norte, 40 litros", "30 árvores plantadas:
 * sobreiro (20) e castanheiro (10)", "100 covas semeadas com mais 4 zonas". `zoneName` gives the other zones' names
 * (undefined for a zone deleted since), `speciesName` the species' names and `speciesRank` their place in the tree legend
 * (oldest species first), so the species come in the same order there and here.
 */
export function entrySentence(
  a: Pick<Activity, 'type' | 'zones' | 'species'>,
  zoneId: string,
  zoneName: (id: string) => string | undefined,
  speciesName: (id: string) => string,
  speciesRank: (id: string) => number = () => 0,
): Part[] {
  const mine = a.zones.find((z) => z.zone_id === zoneId)
  const qty = mine?.quantity != null && mine.unit ? { n: mine.quantity, unit: mine.unit } : null
  const out: Part[] = []

  // what was done, with the count when it is the subject ("30 árvores plantadas")
  if (a.type === 'watering') out.push({ text: 'Regada' })
  else if (a.type === 'fertilizing') out.push({ text: 'Adubada' })
  else if (a.type === 'other') out.push({ text: 'Outra atividade' })
  else if (a.type === 'planting') out.push({ text: qty ? `${amount(qty.n, qty.unit)} ${qty.n === 1 ? 'plantada' : 'plantadas'}` : 'Plantada' })
  else out.push({ text: qty ? `${amount(qty.n, qty.unit)} ${qty.n === 1 ? 'semeada' : 'semeadas'}` : 'Semeada' })

  // done together with other zones: their names, or how many when there are more than three
  const others = a.zones.filter((z) => z.zone_id !== zoneId)
  if (others.length > 3) out.push({ text: ` com mais ${others.length} zonas` })
  else if (others.length > 0) {
    const named = others.flatMap((z) => {
      const n = zoneName(z.zone_id)
      return n === undefined ? [] : [{ text: n, place: true }]
    })
    const gone = others.length - named.length
    const items: Part[] = [...named, ...(gone > 0 ? [{ text: gone === 1 ? 'uma zona apagada' : `${gone} zonas apagadas` }] : [])]
    out.push({ text: ' com ' }, ...joinParts(items))
  }

  if (qty && a.type !== 'planting' && a.type !== 'sowing') out.push({ text: `, ${amount(qty.n, qty.unit)}` })

  if (a.species.length > 0) {
    const names = [...a.species]
      .sort((x, y) => speciesRank(x.species_id) - speciesRank(y.species_id))
      .map((s) => `${speciesName(s.species_id)}${s.quantity != null ? ` (${formatNumber(s.quantity)})` : ''}`)
    out.push({ text: `: ${joinAnd(names)}` })
  }
  return out
}

/** "de 14 em 14 dias", "todos os dias". */
export function everyDays(n: number): string {
  return n === 1 ? 'todos os dias' : `de ${n} em ${n} dias`
}

/**
 * A zone's state in words, for every status: a short `lead` ("Sem rega há 20 dias.") and what follows from it
 * (`rest`: when it needs water again, or why it never does).
 */
export function statusSentence(z: ZoneState, status: ZoneStatus, today: string): { lead: string; rest: string } {
  const dry = daysDry(z, today)
  const again = () => {
    const left = dry === null ? z.current_interval_days : z.current_interval_days - dry
    return left <= 0 ? 'Precisa de rega hoje.' : `Precisa de rega ${left === 1 ? 'amanhã' : `daqui a ${days(left)}`}.`
  }
  switch (status) {
    case 'path':
      return z.kind === 'path'
        ? { lead: 'É um caminho.', rest: 'Não precisa de rega.' }
        : { lead: 'Não é zona de cultivo.', rest: 'Não precisa de rega.' }
    case 'unsown':
      return { lead: 'Sem nada.', rest: 'Ainda não semeaste nem plantaste aqui.' }
    case 'needs-water':
      return { lead: `Sem rega há ${days(dry ?? 0)}.`, rest: `Nesta altura do ano, rega-se ${everyDays(z.current_interval_days)}.` }
    case 'watered':
      return { lead: `Regada ${whenDay(z.last_watered_on ?? today, today)}.`, rest: again() }
    case 'planted':
      return { lead: `Plantada ${whenDay(z.last_planted_on ?? today, today)}.`, rest: again() }
    case 'sown':
      return { lead: `Semeada ${whenDay(z.last_sown_on ?? today, today)}.`, rest: again() }
  }
}
