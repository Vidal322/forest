import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ACTIVITY, activities as activitiesApi, useZoneHistory, type Activity } from '../api/activities'
import { friendlyError } from '../api/errors'
import { fieldPhoto, useField } from '../api/field'
import { plots as plotsApi, zoneName, zoneSubtitle, zones as zonesApi } from '../api/plots'
import { useSpeciesList } from '../api/species'
import { isOpen, resolvedLink, tasks as tasksApi, type Task } from '../api/tasks'
import { ActivityEditForm } from '../components/ActivityEditForm'
import { Flash } from '../components/Flash'
import { TaskForm } from '../components/TaskForm'
import { ZonePhoto } from '../components/ZonePhoto'
import { ZoneTrees } from '../components/ZoneTrees'
import { formatDay } from '../domain/dates'
import { entrySentence, statusSentence } from '../domain/historyWords'
import { speciesSymbols } from '../domain/treeSymbols'
import { zoneStatus } from '../domain/zoneStatus'
import { useFieldToday } from '../hooks/useFieldToday'
import { useFlash } from '../hooks/useFlash'
import { TaskRow, ToastLine } from '../components/TaskRow'
import { useTaskToggle, type Toast } from '../hooks/useTaskToggle'
import { Icon } from '../components/Icon'
import { paintLink } from '../map/paint'

type Editing = { kind: 'activity'; activity: Activity } | { kind: 'task'; task?: Task } | null

/** History entries shown before "Ver tudo". */
const FIRST_ENTRIES = 5

/** Everything about one zone: its state, what happened there, and what is still to do. */
export function ZonePage() {
  const { id } = useParams()
  const zones = zonesApi.useList()
  const plots = plotsApi.useList()
  const history = useZoneHistory(id)
  const tasks = tasksApi.useList()
  const species = useSpeciesList()
  const field = useField()
  const today = useFieldToday()
  const flash = useFlash()
  const [editing, setEditing] = useState<Editing>(null)
  const [formKey, setFormKey] = useState(0)
  const returnFocus = useRef<string | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const { toggle, pinned } = useTaskToggle(useCallback((t: Omit<Toast, 'n'>) => setToast((o) => ({ ...t, n: (o?.n ?? 0) + 1 })), []))
  const allEntries = activitiesApi.useList()

  // "#entry-<id>" (from a task done by that entry): bring the entry into view and mark it
  const location = useLocation()
  const [target, setTarget] = useState<string | null>(null)
  const shownFor = useRef<string | null>(null)
  const targetId = location.hash.startsWith('#entry-') ? location.hash.slice('#entry-'.length) : null
  const targetLoaded = targetId !== null && history.data.some((a) => a.id === targetId)
  useEffect(() => {
    if (!targetId || !targetLoaded || shownFor.current === location.key) return
    shownFor.current = location.key
    setTarget(targetId)
    setShowAll(true) // it may be past the first few
    requestAnimationFrame(() => {
      const el = document.getElementById(`entry-${targetId}`)
      el?.scrollIntoView?.({ block: 'center' })
      el?.focus({ preventScroll: true })
    })
  }, [targetId, targetLoaded, location.key])

  const { show } = flash
  const close = useCallback(
    (message?: string) => {
      setEditing(null)
      if (message) show(message)
      // back to the row or button that opened the form
      requestAnimationFrame(() => {
        const el = returnFocus.current ? document.getElementById(returnFocus.current) : null
        ;(el ?? document.getElementById('zone-add-task'))?.focus()
      })
    },
    [show],
  )
  const done = close
  const open = (next: Exclude<Editing, null>, from: string) => {
    returnFocus.current = from
    setEditing(next)
  }

  const zone = zones.data?.find((z) => z.id === id)
  if (!zone) {
    return (
      <div className="page">
        <p>
          <Link className="link-tap" to="/">
            <Icon name="back" size={18} /> Mapa
          </Link>
        </p>
        {zones.isPending ? (
          <p className="muted">A carregar…</p>
        ) : zones.isError ? (
          <p className="note warn" role="alert">
            {friendlyError(zones.error)}
          </p>
        ) : (
          <>
            <h1>Zona não encontrada</h1>
            <p className="muted">Pode ter sido apagada.</p>
          </>
        )}
      </div>
    )
  }

  const plot = plots.data?.find((p) => p.id === zone.plot_id)
  const status = zoneStatus(zone, today)
  const said = statusSentence(zone, status, today)
  const zoneTasks = (tasks.data ?? []).filter((t) => t.zone_id === zone.id)
  // a task ticked here keeps its place until the page is left (no row slides under the thumb)
  const openTasks = zoneTasks.filter((t) => isOpen(t) || pinned.has(t.id))
  const closedTasks = zoneTasks.filter((t) => !isOpen(t) && !pinned.has(t.id))
  const entries = [...history.data, ...(allEntries.data ?? [])]
  const doneBy = (t: Task) => resolvedLink(t, entries, zones.data ?? [], today)
  const speciesName = new Map((species.data ?? []).map((s) => [s.id, s.common_name ?? s.scientific_name]))
  // species in the tree legend's order (oldest first); deleted ones after them
  const { rank: speciesRank } = speciesSymbols(
    species.data ?? [],
    history.data.flatMap((a) => a.species.map((s) => s.species_id)),
  )
  const otherZone = (zid: string) => {
    const z = zones.data?.find((x) => x.id === zid)
    return z ? zoneName(z) : undefined
  }
  const shown = showAll ? history.data : history.data.slice(0, FIRST_ENTRIES)
  const photo = field.data ? fieldPhoto(field.data) : null

  return (
    <div className="zone-page">
      <div className="zone-page__photo">
        <ZonePhoto zone={zone} zones={zones.data ?? []} status={status} photo={photo} />
        <Link className="zone-page__back" to={`/?zone=${zone.id}`} aria-label="Voltar ao mapa">
          <Icon name="back" />
        </Link>
      </div>
      <div className="zone-page__sheet">
        <div>
          <h1 className="place zone-page__name">{zoneName(zone)}</h1>
          <p className="page-subtitle">{zoneSubtitle(zone, plot)}</p>
        </div>

        <div className="zone-page__status">
          <p>
            <b>{said.lead}</b> {said.rest}
          </p>
          {zone.kind === 'cultivation' && (
            // the map's water tool with this zone painted
            <Link className="btn btn-water" to={paintLink('watering', [zone.id])}>
              <Icon name="water" /> Regar
            </Link>
          )}
        </div>
        {/* the map's other tools (plant, sow, other), with this zone painted */}
        <Link className="btn zone-page__other" to={paintLink(null, [zone.id])}>
          <Icon name="other" /> Outra coisa
        </Link>
        {zone.notes && <p className="zone-page__notes">{zone.notes}</p>}
        <Flash flash={flash} />
        <ToastLine
          toast={toast}
          onUndo={() => {
            toast?.undo?.()
            setToast(null)
          }}
        />

        <section aria-labelledby="zone-tasks">
          <div className="zone-page__head">
            <h2 id="zone-tasks">Tarefas</h2>
            {editing?.kind !== 'task' && (
              <button id="zone-add-task" type="button" className="btn-link" onClick={() => open({ kind: 'task' }, 'zone-add-task')}>
                Acrescentar tarefa
              </button>
            )}
          </div>
          {editing?.kind === 'task' && (
            <TaskForm
              key={`${editing.task?.id ?? 'new'}:${formKey}`}
              task={editing.task ? (zoneTasks.find((t) => t.id === editing.task!.id) ?? editing.task) : undefined}
              onReload={() => void tasks.refetch().then(() => setFormKey((k) => k + 1))}
              plots={plots.data ?? []}
              zones={zones.data ?? []}
              today={today}
              fixedWhere={editing.task ? undefined : `zone:${zone.id}`}
              onDone={done}
              onCancel={() => setEditing(null)}
            />
          )}
          {openTasks.length === 0 ? (
            <p className="muted">Nada por fazer aqui.</p>
          ) : (
            <ul className="list">
              {openTasks.map((t) => (
                <TaskRow key={t.id} task={t} today={today} resolvedBy={doneBy(t)} onEdit={() => open({ kind: 'task', task: t }, `task-${t.id}`)} onToggle={() => toggle(t)} />
              ))}
            </ul>
          )}
          {closedTasks.length > 0 && (
            <>
              <button type="button" className="btn-link" aria-expanded={showClosed} onClick={() => setShowClosed((v) => !v)}>
                {showClosed ? 'Esconder feitas' : `Mostrar feitas (${closedTasks.length})`}
              </button>
              {showClosed && (
                <ul className="list">
                  {closedTasks.map((t) => (
                    <TaskRow key={t.id} task={t} today={today} resolvedBy={doneBy(t)} onEdit={() => open({ kind: 'task', task: t }, `task-${t.id}`)} onToggle={() => toggle(t)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        {zone.kind === 'cultivation' && <ZoneTrees zoneId={zone.id} species={species.data ?? []} onMessage={show} />}

        <section aria-labelledby="zone-history">
          <h2 id="zone-history">Histórico</h2>
          {history.isError && (
            <p className="note warn" role="alert">
              {friendlyError(history.error)}
            </p>
          )}
          {history.offline && history.data.length === 0 && <p className="note">Sem rede. O histórico aparece quando houver rede.</p>}
          {history.data.length === 0 && !history.isPending && !history.offline && <p className="muted">Ainda não registaste nada aqui.</p>}
          <ol className="history" id="zone-history-list">
            {shown.map((a) => {
              if (editing?.kind === 'activity' && editing.activity.id === a.id) {
                return (
                  <li key={a.id} className="history__edit">
                    <ActivityEditForm
                      key={formKey}
                      activity={a}
                      onReload={() => setFormKey((k) => k + 1)}
                      zones={zones.data ?? []}
                      species={species.data ?? []}
                      today={today}
                      onDone={done}
                      onCancel={() => setEditing(null)}
                    />
                  </li>
                )
              }
              const sentence = entrySentence(a, zone.id, otherZone, (sid) => speciesName.get(sid) ?? 'uma espécie apagada', speciesRank)
              return (
                <li key={a.id}>
                  <button
                    id={`entry-${a.id}`}
                    type="button"
                    className={`history__item${target === a.id ? ' is-target' : ''}`}
                    onClick={() => open({ kind: 'activity', activity: a }, `entry-${a.id}`)}
                  >
                    <span className="history__day">
                      <span className="visually-hidden">Editar: {ACTIVITY[a.type].label}, </span>
                      {formatDay(a.performed_on, today)}
                    </span>
                    <span className="history__what">
                      <span className="visually-hidden">: </span>
                      {sentence.map((p, i) =>
                        p.place ? (
                          <i key={i} className="place">
                            {p.text}
                          </i>
                        ) : (
                          <span key={i}>{p.text}</span>
                        ),
                      )}
                      {a.notes && <span className="history__notes">{a.notes}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
          {history.data.length > FIRST_ENTRIES && !showAll && (
            <button type="button" className="btn-link" aria-expanded={false} aria-controls="zone-history-list" onClick={() => setShowAll(true)}>
              Ver tudo ({history.data.length})
            </button>
          )}
        </section>

        <div className="zone-page__shape">
          <Link className="btn" to={`/?edit=${zone.id}`}>
            <Icon name="edit" /> Editar contorno
          </Link>
        </div>
      </div>
    </div>
  )
}
