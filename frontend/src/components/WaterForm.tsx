import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { zonesPhrase, type ActivityInput } from '../api/activities'
import { friendlyError } from '../api/errors'
import { zoneName, type Plot, type Zone } from '../api/plots'
import type { Task } from '../api/tasks'
import { closableTasks } from '../domain/closingTasks'
import { addDays, days, daysBetween, formatDay, formatLongDay } from '../domain/dates'
import type { LogWords } from '../hooks/useLogEntry'
import { ZoneCode } from './ZoneCode'

/** Whole litres, 1 to a million; '' is none. */
function parseLitres(text: string): number | null | 'bad' {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : 'bad'
}

/** "Hoje, 22 de novembro", "Ontem, 21 de novembro", "18 de novembro". */
function dayPhrase(day: string, today: string): string {
  if (day === today) return `Hoje, ${formatLongDay(day, today)}`
  if (day === addDays(today, -1)) return `Ontem, ${formatLongDay(day, today)}`
  return formatLongDay(day, today)
}

/**
 * The water tool's sheet, under the tools: the day, optional litres per zone and a note, the open tasks on the
 * painted zones (only water tasks ticked by default), and "Guardar rega". Everything but the zones is optional.
 */
export function WaterForm({
  painted,
  allZones,
  plots,
  tasks,
  today,
  busy,
  error,
  onSave,
}: {
  /** the painted zones, in the order they were painted */
  painted: Zone[]
  allZones: Zone[]
  plots: Plot[]
  tasks: Task[]
  today: string
  busy: boolean
  /** the server refused the last save */
  error: Error | null
  onSave: (input: ActivityInput, toClose: Task[], words: LogWords) => void
}) {
  // null = today (follows the date if the map stays open past midnight)
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  const [changingDay, setChangingDay] = useState(false)
  const [litres, setLitres] = useState<Record<string, string> | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // tasks ticked or unticked by hand; the others follow the default
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [problem, setProblem] = useState('')
  const ids = { day: useId(), note: useId(), err: useId() }
  // the button that opened a field goes away: focus moves to the field
  const firstLitres = useRef<HTMLInputElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  const focusSoon = (r: RefObject<HTMLElement | null>) => requestAnimationFrame(() => r.current?.focus())

  const day = pickedDay ?? today
  const chosenIds = new Set(painted.map((z) => z.id))
  const closable = closableTasks(tasks, allZones, chosenIds, 'watering')
  const ticked = (t: Task) => ticks[t.id] ?? closable.tickedByDefault(t)
  const shownError = problem || (error ? friendlyError(error) : '')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (painted.length === 0) return setProblem('Toca no mapa nas zonas que regaste.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setProblem('Escolhe o dia da rega.')
    if (day > today) return setProblem('A rega não pode ser depois de hoje.')
    const amounts: Record<string, number | null> = {}
    for (const z of painted) {
      const l = parseLitres(litres?.[z.id] ?? '')
      if (l === 'bad') return setProblem('Os litros são números inteiros, como 20.')
      amounts[z.id] = l
    }
    setProblem('')
    const toClose = closable.list.filter(ticked)
    const where = zonesPhrase(painted.map((z) => zoneName(z)))
    const when = day === today ? '' : `, ${day === addDays(today, -1) ? 'ontem' : `a ${formatDay(day, today)}`}`
    const closed =
      toClose.length === 0 ? '' : ` ${toClose.length === 1 ? 'Tarefa feita' : 'Tarefas feitas'}: ${toClose.map((t) => t.title).join(', ')}.`
    const saved = `Rega guardada em ${where}${when}.${closed}`
    onSave(
      {
        type: 'watering',
        performed_on: day,
        notes: note?.trim() || null,
        zones: painted.map((z) => ({ zone_id: z.id, quantity: amounts[z.id] ?? null, unit: amounts[z.id] != null ? 'litres' : null })),
        species: [],
        base_version: null,
      },
      toClose,
      { saved, queued: `${saved} Vai ser enviada quando houver rede.` },
    )
  }

  return (
    <form className="water-form" onSubmit={submit} noValidate aria-label="Guardar a rega">
      <div className="water-form__day">
        <span>{dayPhrase(day, today)}</span>
        <span className="spacer" />
        <button type="button" className="btn-link" aria-expanded={changingDay} onClick={() => setChangingDay((v) => !v)}>
          Mudar o dia
        </button>
      </div>
      {changingDay && (
        <div className="water-form__pick">
          <label htmlFor={ids.day}>Dia da rega</label>
          <input
            id={ids.day}
            type="date"
            value={day}
            max={today}
            onChange={(e) => {
              const v = e.target.value
              if (!v) return
              setPickedDay(v === today ? null : v)
              setProblem(v > today ? 'A rega não pode ser depois de hoje.' : '')
            }}
          />
        </div>
      )}

      {(litres === null || note === null) && (
        <div className="water-form__more">
          {litres === null && (
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setLitres({})
                focusSoon(firstLitres)
              }}
            >
              Acrescentar litros
            </button>
          )}
          {note === null && (
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setNote('')
                focusSoon(noteField)
              }}
            >
              Acrescentar uma nota
            </button>
          )}
        </div>
      )}
      {litres !== null && (
        <fieldset className="water-form__litres">
          <legend>Litros em cada zona (opcional)</legend>
          {painted.map((z, i) => (
            <label key={z.id} className="per-zone__row">
              <span>
                <ZoneCode zone={z} /> <span className="place">{zoneName(z)}</span>
                <span className="visually-hidden">, litros</span>
              </span>
              <span className="water-form__amount">
                <input
                  inputMode="numeric"
                  ref={i === 0 ? firstLitres : undefined}
                  value={litres[z.id] ?? ''}
                  onChange={(e) => setLitres({ ...litres, [z.id]: e.target.value })}
                />
                <span aria-hidden="true">litros</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {note !== null && (
        <div className="water-form__note">
          <label htmlFor={ids.note}>Nota</label>
          <textarea id={ids.note} rows={2} maxLength={2000} ref={noteField} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      {closable.list.map((t) => {
        const late = t.due_on !== null && t.due_on < today ? daysBetween(t.due_on, today) : 0
        const plot = t.zone_id === null ? plots.find((p) => p.id === t.plot_id) : undefined
        const zone = t.zone_id !== null && painted.length > 1 ? allZones.find((z) => z.id === t.zone_id) : undefined
        return (
          <label key={t.id} className="water-form__task">
            <input type="checkbox" checked={ticked(t)} onChange={(e) => setTicks((cur) => ({ ...cur, [t.id]: e.target.checked }))} />
            <span>
              Fechar também a tarefa <b>{t.title}</b>
              {zone && (
                <>
                  {' '}em <span className="place">{zoneName(zone)}</span>
                </>
              )}
              {plot && (
                <>
                  {' '}de toda a parcela <span className="place">{plot.name}</span>
                </>
              )}
              {late > 0 && `, com ${days(late)} de atraso`}
            </span>
          </label>
        )
      })}

      {shownError && (
        <p id={ids.err} className="form__error" role="alert">
          {shownError}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy} aria-describedby={shownError ? ids.err : undefined}>
        {busy ? 'A guardar…' : 'Guardar rega'}
      </button>
    </form>
  )
}
