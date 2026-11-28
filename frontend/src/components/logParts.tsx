import { useId, useState } from 'react'
import { zoneName, type Plot, type Zone } from '../api/plots'
import type { Task } from '../api/tasks'
import { days, daysBetween } from '../domain/dates'
import { dayPhrase } from '../domain/logWords'

/** The pieces every painting tool's form shares: the day and the tasks it can close. */

/** The day of the work, today unless changed with "Mudar o dia" (never a future day). */
export function DayLine({ day, today, label, onPick }: { day: string; today: string; label: string; onPick: (day: string) => void }) {
  const [changing, setChanging] = useState(false)
  const id = useId()
  return (
    <>
      <div className="log-form__day">
        <span>{dayPhrase(day, today)}</span>
        <span className="spacer" />
        <button type="button" className="btn-link" aria-expanded={changing} onClick={() => setChanging((v) => !v)}>
          Mudar o dia
        </button>
      </div>
      {changing && (
        <div className="log-form__pick">
          <label htmlFor={id}>{label}</label>
          <input
            id={id}
            type="date"
            value={day}
            max={today}
            onChange={(e) => {
              if (e.target.value) onPick(e.target.value)
            }}
          />
        </div>
      )}
    </>
  )
}

/** The open tasks on the painted zones, each with a tick to close it with this entry (M1's rule picks the defaults). */
export function ClosingTasks({
  list,
  ticked,
  onTick,
  painted,
  allZones,
  plots,
  today,
}: {
  list: Task[]
  ticked: (t: Task) => boolean
  onTick: (t: Task, on: boolean) => void
  painted: Zone[]
  allZones: Zone[]
  plots: Plot[]
  today: string
}) {
  return list.map((t) => {
    const late = t.due_on !== null && t.due_on < today ? daysBetween(t.due_on, today) : 0
    const plot = t.zone_id === null ? plots.find((p) => p.id === t.plot_id) : undefined
    const zone = t.zone_id !== null && painted.length > 1 ? allZones.find((z) => z.id === t.zone_id) : undefined
    return (
      <label key={t.id} className="log-form__task">
        <input type="checkbox" checked={ticked(t)} onChange={(e) => onTick(t, e.target.checked)} />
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
  })
}
