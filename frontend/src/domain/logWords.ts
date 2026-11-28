import { zonesPhrase } from '../api/activities'
import { zoneName, type Zone } from '../api/plots'
import type { Task } from '../api/tasks'
import type { LogWords } from '../hooks/useLogEntry'
import { addDays, formatDay, formatLongDay } from './dates'

/** Words and numbers the painting tools' forms share. */

/** A whole number from 1 to a million; '' is none. */
export function parseWhole(text: string): number | null | 'bad' {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : 'bad'
}

/** "Hoje, 22 de novembro", "Ontem, 21 de novembro", "18 de novembro". */
export function dayPhrase(day: string, today: string): string {
  if (day === today) return `Hoje, ${formatLongDay(day, today)}`
  if (day === addDays(today, -1)) return `Ontem, ${formatLongDay(day, today)}`
  return formatLongDay(day, today)
}

/**
 * What the map says once the entry is saved: "Plantação guardada em Clareira e Alto, ontem. Tarefa feita: …", the
 * same with "Vai ser enviada quando houver rede." when it waits on the phone, and "Plantação anulada." after Anular.
 * `word` is the feminine noun of the work ("Rega", "Plantação", "Atividade").
 */
export function logWords(word: string, painted: Zone[], day: string, today: string, toClose: Task[]): LogWords {
  const where = zonesPhrase(painted.map((z) => zoneName(z)))
  const when = day === today ? '' : `, ${day === addDays(today, -1) ? 'ontem' : `a ${formatDay(day, today)}`}`
  const closed =
    toClose.length === 0 ? '' : ` ${toClose.length === 1 ? 'Tarefa feita' : 'Tarefas feitas'}: ${toClose.map((t) => t.title).join(', ')}.`
  const saved = `${word} guardada em ${where}${when}.${closed}`
  return { saved, queued: `${saved} Vai ser enviada quando houver rede.`, undone: `${word} anulada.` }
}
