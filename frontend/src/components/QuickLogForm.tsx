import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import type { ActivityInput, QuantityUnit } from '../api/activities'
import { friendlyError } from '../api/errors'
import { zoneName, type Plot, type Zone } from '../api/plots'
import type { Task } from '../api/tasks'
import { closableTasks } from '../domain/closingTasks'
import type { LogWords } from '../hooks/useLogEntry'
import { logWords, parseWhole } from '../domain/logWords'
import { ClosingTasks, DayLine } from './logParts'
import { ZoneCode } from './ZoneCode'

export type QuickType = 'watering' | 'fertilizing' | 'other'

/** What each quick form says; `amount` is the optional quantity per zone (none for "Outra atividade"). */
const QUICK: Record<
  QuickType,
  {
    word: string
    form: string
    button: string
    dayLabel: string
    future: string
    none: string
    amount: { unit: QuantityUnit; add: string; legend: string; label: string; bad: string } | null
  }
> = {
  watering: {
    word: 'Rega',
    form: 'Guardar a rega',
    button: 'Guardar rega',
    dayLabel: 'Dia da rega',
    future: 'A rega não pode ser depois de hoje.',
    none: 'Toca no mapa nas zonas que regaste.',
    amount: { unit: 'litres', add: 'Acrescentar litros', legend: 'Litros em cada zona (opcional)', label: 'litros', bad: 'Os litros são números inteiros a partir de 1, como 20.' },
  },
  fertilizing: {
    word: 'Adubação',
    form: 'Guardar a adubação',
    button: 'Guardar adubação',
    dayLabel: 'Dia da adubação',
    future: 'A adubação não pode ser depois de hoje.',
    none: 'Toca no mapa nas zonas que adubaste.',
    amount: { unit: 'kg', add: 'Acrescentar kg', legend: 'Quilos em cada zona (opcional)', label: 'kg', bad: 'Os quilos são números inteiros a partir de 1, como 5.' },
  },
  other: {
    word: 'Atividade',
    form: 'Guardar a atividade',
    button: 'Guardar atividade',
    dayLabel: 'Dia da atividade',
    future: 'A atividade não pode ser depois de hoje.',
    none: 'Toca no mapa nas zonas onde trabalhaste.',
    amount: null,
  },
}

/**
 * The sheet under the tools for work that needs no second step: a watering, a fertilising or another activity. The
 * day, an optional amount per zone (litres, kg) and note, the open tasks on the painted zones (only those this work
 * finishes ticked by default), and the save button. "Outra atividade" needs a note: it says what was done.
 */
export function QuickLogForm({
  type,
  painted,
  allZones,
  plots,
  tasks,
  today,
  busy,
  error,
  onSave,
}: {
  type: QuickType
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
  const say = QUICK[type]
  const noteNeeded = type === 'other'
  // null = today (follows the date if the map stays open past midnight)
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  const [amounts, setAmounts] = useState<Record<string, string> | null>(null)
  const [note, setNote] = useState<string | null>(noteNeeded ? '' : null)
  // tasks ticked or unticked by hand; the others follow the default
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [problem, setProblem] = useState('')
  const ids = { note: useId(), err: useId() }
  // the button that opened a field goes away: focus moves to the field
  const firstAmount = useRef<HTMLInputElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  const focusSoon = (r: RefObject<HTMLElement | null>) => requestAnimationFrame(() => r.current?.focus())

  const day = pickedDay ?? today
  const chosenIds = new Set(painted.map((z) => z.id))
  const closable = closableTasks(tasks, allZones, chosenIds, type)
  const ticked = (t: Task) => ticks[t.id] ?? closable.tickedByDefault(t)
  const shownError = problem || (error ? friendlyError(error) : '')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (painted.length === 0) return setProblem(say.none)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setProblem('Escolhe o dia.')
    if (day > today) return setProblem(say.future)
    const counts: Record<string, number | null> = {}
    for (const z of painted) {
      const n = parseWhole(amounts?.[z.id] ?? '')
      if (n === 'bad') return setProblem(say.amount?.bad ?? '')
      counts[z.id] = n
    }
    const notes = note?.trim() || null
    if (noteNeeded && !notes) {
      setProblem('Escreve na nota o que fizeste.')
      noteField.current?.focus()
      return
    }
    setProblem('')
    const toClose = closable.list.filter(ticked)
    const unit = say.amount?.unit ?? null
    onSave(
      {
        type,
        performed_on: day,
        notes,
        zones: painted.map((z) => ({ zone_id: z.id, quantity: counts[z.id] ?? null, unit: counts[z.id] != null ? unit : null })),
        species: [],
        base_version: null,
      },
      toClose,
      logWords(say.word, painted, day, today, toClose),
    )
  }

  return (
    <form className="log-form" onSubmit={submit} noValidate aria-label={say.form}>
      <DayLine
        day={day}
        today={today}
        label={say.dayLabel}
        onPick={(v) => {
          setPickedDay(v === today ? null : v)
          setProblem(v > today ? say.future : '')
        }}
      />

      {((say.amount && amounts === null) || note === null) && (
        <div className="log-form__more">
          {say.amount && amounts === null && (
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setAmounts({})
                focusSoon(firstAmount)
              }}
            >
              {say.amount.add}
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
      {say.amount && amounts !== null && (
        <fieldset className="log-form__amounts">
          <legend>{say.amount.legend}</legend>
          {painted.map((z, i) => (
            <label key={z.id} className="per-zone__row">
              <span>
                <ZoneCode zone={z} /> <span className="place">{zoneName(z)}</span>
                <span className="visually-hidden">, {say.amount!.label}</span>
              </span>
              <span className="log-form__amount">
                <input
                  inputMode="numeric"
                  ref={i === 0 ? firstAmount : undefined}
                  value={amounts[z.id] ?? ''}
                  onChange={(e) => setAmounts({ ...amounts, [z.id]: e.target.value })}
                />
                <span aria-hidden="true">{say.amount!.label}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {note !== null && (
        <div className="log-form__note">
          <label htmlFor={ids.note}>{noteNeeded ? 'Nota: o que fizeste?' : 'Nota'}</label>
          <textarea
            id={ids.note}
            rows={2}
            maxLength={2000}
            ref={noteField}
            value={note}
            required={noteNeeded}
            onChange={(e) => {
              setNote(e.target.value)
              // the note that was missing is being written
              if (noteNeeded && e.target.value.trim()) setProblem('')
            }}
          />
        </div>
      )}

      <ClosingTasks
        list={closable.list}
        ticked={ticked}
        onTick={(t, on) => setTicks((cur) => ({ ...cur, [t.id]: on }))}
        painted={painted}
        allZones={allZones}
        plots={plots}
        today={today}
      />

      {shownError && (
        <p id={ids.err} className="form__error" role="alert">
          {shownError}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy} aria-describedby={shownError ? ids.err : undefined}>
        {busy ? 'A guardar…' : say.button}
      </button>
    </form>
  )
}

/** The Outro tool: first which work it was (Adubar or another activity), then its quick form. */
export function OtherLogForm(props: Omit<Parameters<typeof QuickLogForm>[0], 'type'>) {
  const [kind, setKind] = useState<'fertilizing' | 'other' | null>(null)
  return (
    <>
      <fieldset className="log-form__kind">
        <legend>O que fizeste?</legend>
        <div className="seg">
          {(
            [
              ['fertilizing', 'Adubar'],
              ['other', 'Outra atividade'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className="seg__opt" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      {kind && <QuickLogForm key={kind} type={kind} {...props} />}
    </>
  )
}
