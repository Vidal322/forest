import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { ActivityInput, ActivitySpecies } from '../api/activities'
import { friendlyError } from '../api/errors'
import { zoneName, type Plot, type Zone } from '../api/plots'
import { useSpeciesList } from '../api/species'
import type { Task } from '../api/tasks'
import { closableTasks } from '../domain/closingTasks'
import type { LogWords } from '../hooks/useLogEntry'
import { Icon } from './Icon'
import { logWords, parseWhole } from '../domain/logWords'
import { ClosingTasks, DayLine } from './logParts'
import { ZoneCode } from './ZoneCode'

export type StepType = 'planting' | 'sowing'
type SowUnit = 'holes' | 'seeds'

const MAX = 1_000_000

const arvores = (n: number) => (n === 1 ? '1 árvore' : `${n} árvores`)

/** −, the number (typed or stepped), +: a count for one zone. Empty is "not counted". */
function Stepper({ zone, value, onChange, one, many }: { zone: Zone; value: string; onChange: (v: string) => void; one: string; many: string }) {
  const name = zoneName(zone)
  const n = parseWhole(value)
  const count = typeof n === 'number' ? n : 0
  return (
    <div className="stepper">
      <span className="stepper__zone">
        <ZoneCode zone={zone} /> <span className="place">{name}</span>
      </span>
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Menos uma ${one} em ${name}`}
        disabled={count === 0}
        onClick={() => onChange(count <= 1 ? '' : String(count - 1))}
      >
        <Icon name="minus" />
      </button>
      <label className="stepper__field">
        <span className="visually-hidden">{`${many} em ${name}`}</span>
        <input inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Mais uma ${one} em ${name}`}
        disabled={count >= MAX}
        onClick={() => onChange(String(n === 'bad' ? 1 : count + 1))}
      >
        <Icon name="add" />
      </button>
    </div>
  )
}

/**
 * The second step of Plantar and Semear (plantar.html), over most of the map: a count per painted zone (trees; or
 * covas or sementes), the species (or the seed mix) with optional counts, the day, a note, the tasks it closes, and
 * the save button. ← goes back to the painting with the zones kept (this form stays, hidden, with what was typed).
 */
export function PlantSowForm({
  type,
  hidden,
  painted,
  allZones,
  plots,
  tasks,
  today,
  busy,
  error,
  onBack,
  onSave,
}: {
  type: StepType
  hidden: boolean
  painted: Zone[]
  allZones: Zone[]
  plots: Plot[]
  tasks: Task[]
  today: string
  busy: boolean
  error: Error | null
  onBack: () => void
  onSave: (input: ActivityInput, toClose: Task[], words: LogWords) => void
}) {
  const planting = type === 'planting'
  const speciesList = useSpeciesList()
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [unit, setUnit] = useState<SowUnit>('holes')
  // species id → count text, in the order they were picked
  const [species, setSpecies] = useState<[string, string][]>([])
  const [note, setNote] = useState<string | null>(null)
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [problem, setProblem] = useState('')
  const ids = { title: useId(), note: useId(), err: useId(), status: useId() }
  const heading = useRef<HTMLHeadingElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  // shown: the heading takes the focus (the button that opened the step is gone)
  useEffect(() => {
    if (!hidden) heading.current?.focus()
  }, [hidden])

  const day = pickedDay ?? today
  const closable = closableTasks(tasks, allZones, new Set(painted.map((z) => z.id)), type)
  const ticked = (t: Task) => ticks[t.id] ?? closable.tickedByDefault(t)
  const shownError = problem || (error ? friendlyError(error) : '')
  const sum = (values: string[]) => values.reduce((s, v) => s + (typeof parseWhole(v) === 'number' ? (parseWhole(v) as number) : 0), 0)
  const trees = sum(painted.map((z) => counts[z.id] ?? ''))
  // a species deleted meanwhile drops out
  const picked = species.filter(([id]) => speciesList.data?.some((s) => s.id === id))
  const withSpecies = sum(picked.map(([, c]) => c))
  const word = planting ? 'Plantação' : 'Sementeira'
  const where = painted.length === 1 ? zoneName(painted[0]!) : `${painted.length} zonas`
  const future = `A ${word.toLowerCase()} não pode ser depois de hoje.`
  const one = planting ? 'árvore' : unit === 'holes' ? 'cova' : 'semente'
  const many = planting ? 'Árvores' : unit === 'holes' ? 'Covas' : 'Sementes'

  const pick = (id: string) =>
    setSpecies((cur) => {
      if (cur.some(([x]) => x === id)) return cur.filter(([x]) => x !== id)
      // a planting's first species takes the trees not yet given one
      const left = planting ? trees - withSpecies : 0
      return [...cur, [id, left > 0 ? String(left) : '']]
    })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (painted.length === 0) return setProblem('Volta ao mapa e pinta as zonas.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setProblem('Escolhe o dia.')
    if (day > today) return setProblem(future)
    const perZone: Record<string, number | null> = {}
    for (const z of painted) {
      const n = parseWhole(counts[z.id] ?? '')
      if (n === 'bad') return setProblem(`As ${many.toLowerCase()} são números inteiros a partir de 1, como 30.`)
      perZone[z.id] = n
    }
    const sp: ActivitySpecies[] = []
    for (const [id, text] of picked) {
      const n = parseWhole(text)
      if (n === 'bad') return setProblem(`As ${planting ? 'árvores' : 'sementes'} por espécie são números inteiros a partir de 1.`)
      sp.push({ species_id: id, quantity: n, unit: n === null ? null : planting ? 'trees' : 'seeds', notes: null })
    }
    setProblem('')
    const zoneUnit = planting ? 'trees' : unit
    const toClose = closable.list.filter(ticked)
    onSave(
      {
        type,
        performed_on: day,
        notes: note?.trim() || null,
        zones: painted.map((z) => ({ zone_id: z.id, quantity: perZone[z.id] ?? null, unit: perZone[z.id] != null ? zoneUnit : null })),
        species: sp,
        base_version: null,
      },
      toClose,
      logWords(word, painted, day, today, toClose),
    )
  }

  // planting: do the species add up to the trees? (saving is allowed either way)
  let speciesStatus: { ok: boolean; text: string } | null = null
  if (planting && trees > 0 && (speciesList.data ?? []).length > 0) {
    if (withSpecies === trees) speciesStatus = { ok: true, text: trees === 1 ? 'A árvore tem espécie' : `Todas as ${trees} árvores têm espécie` }
    else if (withSpecies < trees) speciesStatus = { ok: false, text: `${arvores(trees - withSpecies)} ainda sem espécie` }
    else speciesStatus = { ok: false, text: `As espécies somam ${arvores(withSpecies)}, mais ${withSpecies - trees} do que as plantadas` }
  }

  return (
    <form className="log-form log-step" hidden={hidden} onSubmit={submit} noValidate aria-labelledby={ids.title}>
      <div className="log-step__head">
        <button type="button" className="log-step__back" aria-label="Voltar às zonas pintadas" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2 id={ids.title} ref={heading} tabIndex={-1}>
          {planting ? 'Plantar' : 'Semear'} em <span className={painted.length === 1 ? 'place' : undefined}>{where}</span>
        </h2>
      </div>

      <fieldset className="log-step__part">
        <legend>{planting ? 'Quantas árvores?' : unit === 'holes' ? 'Quantas covas?' : 'Quantas sementes?'}</legend>
        {!planting && (
          <div className="seg" role="radiogroup" aria-label="Contar em">
            {(
              [
                ['holes', 'covas'],
                ['seeds', 'sementes'],
              ] as const
            ).map(([u, label]) => (
              <label key={u} className="seg__opt">
                <input type="radio" name={`${ids.title}-unit`} checked={unit === u} onChange={() => setUnit(u)} />
                {label}
              </label>
            ))}
          </div>
        )}
        {painted.map((z) => (
          <Stepper
            key={z.id}
            zone={z}
            value={counts[z.id] ?? ''}
            onChange={(v) => setCounts((cur) => ({ ...cur, [z.id]: v }))}
            one={one}
            many={many}
          />
        ))}
      </fieldset>

      <fieldset className="log-step__part">
        <legend>
          {planting ? 'Que espécies?' : 'Que sementes?'} <span className="muted">(opcional)</span>
        </legend>
        {(speciesList.data ?? []).length === 0 ? (
          <p className="muted">
            {speciesList.isPending ? 'A carregar as espécies…' : 'Ainda não há espécies.'}{' '}
            {!speciesList.isPending && <Link to="/species">Acrescentar espécies</Link>}
          </p>
        ) : (
          <div className="species-picks">
            {(speciesList.data ?? []).map((s) => {
              const at = picked.find(([x]) => x === s.id)
              const name = s.common_name ?? s.scientific_name
              return (
                <span key={s.id} className="species-pick">
                  <button type="button" className="species-pick__name" aria-pressed={Boolean(at)} onClick={() => pick(s.id)}>
                    {name}
                  </button>
                  {at && (
                    <input
                      inputMode="numeric"
                      className="species-pick__count"
                      aria-label={`Quantas ${planting ? 'árvores' : 'sementes'} de ${name}?`}
                      value={at[1]}
                      onChange={(e) => setSpecies((cur) => cur.map((p) => (p[0] === s.id ? [s.id, e.target.value] : p)))}
                    />
                  )}
                </span>
              )
            })}
          </div>
        )}
        {speciesStatus && (
          <p id={ids.status} className={`log-step__status${speciesStatus.ok ? '' : ' log-step__status--warn'}`} aria-live="polite">
            <Icon name={speciesStatus.ok ? 'check' : 'warn'} size={18} />
            {speciesStatus.text}
          </p>
        )}
      </fieldset>

      <DayLine
        day={day}
        today={today}
        label={`Dia da ${word.toLowerCase()}`}
        onPick={(v) => {
          setPickedDay(v === today ? null : v)
          setProblem(v > today ? future : '')
        }}
      />
      {note === null ? (
        <button
          type="button"
          className="btn-link log-form__add-note"
          onClick={() => {
            setNote('')
            requestAnimationFrame(() => noteField.current?.focus())
          }}
        >
          Acrescentar uma nota
        </button>
      ) : (
        <div className="log-form__note">
          <label htmlFor={ids.note}>Nota</label>
          <textarea id={ids.note} rows={2} maxLength={2000} ref={noteField} value={note} onChange={(e) => setNote(e.target.value)} />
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

      <div className="log-step__save">
        {shownError && (
          <p id={ids.err} className="form__error" role="alert">
            {shownError}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-big btn-block" disabled={busy} aria-describedby={shownError ? ids.err : undefined}>
          {busy ? 'A guardar…' : planting ? 'Guardar plantação' : 'Guardar sementeira'}
        </button>
      </div>
    </form>
  )
}
