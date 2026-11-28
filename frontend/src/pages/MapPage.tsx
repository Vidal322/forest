import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { friendlyError } from '../api/errors'
import { fieldPhoto, useField } from '../api/field'
import { plots as plotsApi, useZonesAsOf, withStateOf, zones as zonesApi } from '../api/plots'
import { tasks as tasksApi } from '../api/tasks'
import { useDeviceSetting } from '../app/device'
import { AsOfBanner, AsOfControl } from '../components/AsOf'
import { FieldMap } from '../components/FieldMap'
import { DrawMenu } from '../components/DrawMenu'
import { Legend } from '../components/Legend'
import { ShapeEditor } from '../components/ShapeEditor'
import { TaskSheet } from '../components/TaskSheet'
import { ZoneList } from '../components/ZoneList'
import { ZoneSheet } from '../components/ZoneSheet'
import { byNeed, zoneStatus } from '../domain/zoneStatus'
import { useDebounced } from '../hooks/useDebounced'
import { useFieldToday } from '../hooks/useFieldToday'
import { checkDraft, editDraft, withCorners, type Draft } from '../map/draft'
import { DrawLayer } from '../map/DrawLayer'
import { FieldLayers } from '../map/FieldLayers'
import { LAYER_LABEL, parseLayers, type MapLayers } from '../map/layers'
import { zoneMarks } from '../map/marks'
import { FitTo } from '../map/FitTo'
import { TaskPins } from '../map/TaskPins'
import { taskSpots } from '../map/taskSpots'
import { Icon } from '../components/Icon'
import { DryBanner } from '../components/DryBanner'
import { PlotSwitcher } from '../components/PlotSwitcher'
import { parsePlotChoice, type PlotChoice } from '../map/plotChoice'
import { chooseTool, keepZones, paintFromParams, startPaint, takeLast, toggleZone, type Paint, type PaintTool } from '../map/paint'
import { PaintBanner, PaintTools, PaintZoneList } from '../components/PaintTools'
import { OtherLogForm, QuickLogForm } from '../components/QuickLogForm'
import { PlantSowForm } from '../components/PlantSowForm'
import { useLogEntry } from '../hooks/useLogEntry'

/** While painting with no zone yet: where to tap. */
const HINT: Record<PaintTool, string> = {
  watering: 'Toca no mapa nas zonas que regaste, ou escolhe-as da lista.',
  planting: 'Toca no mapa nas zonas onde plantaste, ou escolhe-as da lista.',
  sowing: 'Toca no mapa nas zonas onde semeaste, ou escolhe-as da lista.',
  other: 'Toca no mapa nas zonas onde trabalhaste, ou escolhe-as da lista.',
}

/** The second step covers most of the map: its strip on top (or, on a wide screen, the right of the side sheet). */
const STEP_PAD = { phone: { topLeft: [16, 16], bottomRight: [16, 40] }, wide: { topLeft: [436, 24], bottomRight: [24, 24] } } as const

/**
 * A plot's fit: room for the plot switcher and banner on top, the map's buttons at the bottom and, on a phone, the
 * tools under them (`dock`, their height now: it changes as a painting ends).
 */
function plotPad(dock: number) {
  return {
    phone: { topLeft: [16, 150], bottomRight: [16, 72 + dock] },
    wide: { topLeft: [16, 150], bottomRight: [16, 72] },
  } as const
}

/** The legend, in a sheet over the bottom of the map like a zone's: room to read it, the map still in sight. */
function LegendSheet({ onClose }: { onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <section className="sheet" id="map-legend" aria-labelledby="map-legend-title">
      <div className="row">
        <h2 id="map-legend-title" ref={heading} tabIndex={-1}>
          Legenda
        </h2>
        <span className="spacer" />
        <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Fechar">
          <Icon name="close" />
        </button>
      </div>
      <Legend />
    </section>
  )
}

export function MapPage() {
  const field = useField()
  const plots = plotsApi.useList()
  const zones = zonesApi.useList()
  const tasks = tasksApi.useList()
  const [layers, setLayers] = useDeviceSetting<MapLayers>('map.layers', parseLayers)
  // the task pin whose sheet is open: "zone:<id>" or "plot:<id>"
  const [taskAt, setTaskAt] = useState<string | null>(null)
  // ?zone=<id> opens a zone's sheet, ?edit=<id> its outline editor (links from the zone page)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('zone'))
  // a zone opened from a list or a link is centred on the map; a tapped one is already in sight
  const [centreSelected, setCentreSelected] = useState(true)
  const [panel, setPanel] = useState<'zones' | 'layers' | 'legend' | null>(null)
  // the plot the map is about ("all" for every plot): remembered on the phone
  const [plotChoice, setPlotChoice] = useDeviceSetting<PlotChoice>('map.plot', parsePlotChoice)
  // bumped to fit the map to the chosen plot (on a choice, and once when the remembered plot is known)
  const [fitRequest, setFitRequest] = useState(0)
  const [fittedOnOpen, setFittedOnOpen] = useState(false)
  const marks = useMemo(() => zoneMarks(zones.data ?? []), [zones.data])
  const returnFocus = useRef<HTMLElement | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; n: number; undo?: { run: () => void; done: string } } | null>(null)
  // logging by painting (null: the map as usual); `paintRun` gives each painting a fresh form
  const [paint, setPaint] = useState<Paint | null>(null)
  const [paintRun, setPaintRun] = useState(0)
  // a painting that ends (saved, or left) gives the map back its height (a phone): the plot is fitted in it again
  const [wasPainting, setWasPainting] = useState(false)
  const [paintEnded, setPaintEnded] = useState(0)
  if ((paint !== null) !== wasPainting) {
    setWasPainting(paint !== null)
    if (paint === null) setPaintEnded((n) => n + 1)
  }
  // Plantar and Semear: the second step (counts and species) over most of the map
  const [step, setStep] = useState(false)
  // counts the times the step opened: with the dock's height, it asks for a fit (see stepFit below)
  const [stepOpened, setStepOpened] = useState(0)
  const continueBtn = useRef<HTMLButtonElement>(null)
  // the tools' height, so the map's buttons sit above them
  const [dockHeight, setDockHeight] = useState<number | null>(null)
  const dockEl = useRef<HTMLDivElement | null>(null)
  const dockRef = useCallback((el: HTMLDivElement | null) => {
    dockEl.current = el
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setDockHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  // read when the fit runs, after the map's box has settled
  const fitPad = useCallback(() => plotPad(dockEl.current?.offsetHeight ?? 0), [])
  const photo = field.data ? fieldPhoto(field.data) : null
  const today = useFieldToday()
  // "show state as of": a past day whose colours the map shows (null = today)
  const [asOf, setAsOf] = useState<string | null>(null)
  const viewing = asOf !== null && asOf < today ? asOf : null
  const past = useZonesAsOf(useDebounced(viewing, 250)) // not one request per step of a dragged slider
  const pastExact = viewing !== null && past.data?.day === viewing
  const pastFailed =
    viewing !== null && !pastExact && (past.isError || past.fetchStatus === 'paused')
      ? past.isError
        ? friendlyError(past.error)
        : 'Sem rede: até haver, o mapa mostra hoje.'
      : null
  // while the next day loads, the last one stays; if it can't load, today's colours (the banner says so)
  const pastState = viewing !== null && !pastFailed ? (past.data ?? null) : null
  const mapZones = zones.data && pastState ? withStateOf(zones.data, pastState.zones) : zones.data
  const statusDay = pastState?.day ?? today

  // a remembered plot that is gone (deleted, or never synced) means every plot
  const chosenPlot = plotChoice === 'all' ? undefined : plots.data?.find((p) => p.id === plotChoice)
  if (!fittedOnOpen && plots.data) {
    setFittedOnOpen(true)
    if (chosenPlot) setFitRequest((n) => n + 1)
  }
  const choosePlot = (choice: PlotChoice) => {
    setPlotChoice(choice)
    setFitRequest((n) => n + 1)
  }

  const editId = params.get('edit')
  const [handledEdit, setHandledEdit] = useState<string | null>(null)
  if (editId && editId !== handledEdit && zones.data) {
    // adjusting state during render (React's pattern for reacting to a changed input)
    setHandledEdit(editId)
    const z = zones.data.find((x) => x.id === editId)
    if (z) setDraft(editDraft('zone', z))
  }
  useEffect(() => {
    if (editId && handledEdit === editId) setParams({}, { replace: true })
  }, [editId, handledEdit, setParams])

  // short confirmations ("Parcela 1 acrescentada.") fade after a few seconds; one with "Anular" stays a little longer
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 4000)
    return () => clearTimeout(t)
  }, [toast])
  const say = useCallback(
    (text: string, undo?: { run: () => void; done: string }) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1, undo })),
    [],
  )

  // ?tool=watering&paint=<id>… (the zone page, links) opens the map painting those zones
  const paintParams = params.has('tool') || params.has('paint') ? params.toString() : null
  const [handledPaint, setHandledPaint] = useState<string | null>(null)
  if (paintParams && paintParams !== handledPaint) {
    setHandledPaint(paintParams)
    const p = paintFromParams(params)
    if (p) {
      setPaint(p)
      setPaintRun((n) => n + 1)
      setStep(false)
      setSelectedId(null)
    }
  }
  useEffect(() => {
    if (paintParams && handledPaint === paintParams) setParams({}, { replace: true })
  }, [paintParams, handledPaint, setParams])
  // a painted zone deleted meanwhile is dropped
  if (paint && zones.data) {
    const live = new Set(zones.data.map((z) => z.id))
    const kept = keepZones(paint, (id) => live.has(id))
    if (kept !== paint) setPaint(kept)
  }
  // the second step needs zones: with none left (deleted meanwhile), back to the painting
  if (step && (!paint || paint.zones.length === 0)) setStep(false)

  const saved = useCallback(
    (r: { text: string; undone: string; undo: () => void }) => {
      // back to the map with no tool
      setPaint(null)
      setStep(false)
      say(r.text, { run: r.undo, done: r.undone })
    },
    [say],
  )
  const logEntry = useLogEntry(saved)

  const startPainting = (p: Paint) => {
    setAsOf(null) // what is logged is about today
    setMenuOpen(false)
    setPanel(null)
    dropZone()
    setTaskAt(null)
    if (!logEntry.busy) logEntry.clear()
    setPaint(p)
    setPaintRun((n) => n + 1)
    setStep(false)
  }
  const pickTool = (tool: PaintTool) => {
    if (paint) setPaint(chooseTool(paint, tool))
    else startPainting(chooseTool(null, tool))
  }

  const startDraft = (d: Draft) => {
    setAsOf(null) // drawing is about the field now
    setMenuOpen(false)
    setPanel(null)
    setSelectedId(null)
    setTaskAt(null)
    setDraft(d)
  }
  const finishDraft = useCallback((message: string, selectZoneId?: string) => {
    setDraft(null)
    setToast((t) => ({ text: message, n: (t?.n ?? 0) + 1 }))
    if (selectZoneId) {
      setCentreSelected(false)
      setSelectedId(selectZoneId)
    }
  }, [])

  const select = useCallback((z: { id: string }, centre = false) => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setTaskAt(null)
    setCentreSelected(centre)
    setSelectedId(z.id)
  }, [])
  const tapZone = useCallback((z: { id: string }) => select(z), [select])
  const paintZone = useCallback((z: { id: string }) => setPaint((p) => (p ? toggleZone(p, z.id) : p)), [])
  const dropZone = useCallback(() => {
    setSelectedId(null)
    // a closed sheet must not come back on reload or Back
    setParams((p) => {
      if (!p.has('zone')) return p
      const next = new URLSearchParams(p)
      next.delete('zone')
      return next
    }, { replace: true })
  }, [setParams])
  const closeSheet = useCallback(() => {
    dropZone()
    const back = returnFocus.current
    if (back?.isConnected) requestAnimationFrame(() => back.focus())
  }, [dropZone])
  const pickTasks = useCallback(
    (spot: { key: string }) => {
      // a pin tapped while a zone's sheet is open: focus goes back where it was before that sheet
      if (!selectedId) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      dropZone()
      setPanel(null)
      setTaskAt(spot.key)
    },
    [selectedId, dropZone],
  )
  const closeTasks = useCallback(() => {
    setTaskAt(null)
    const back = returnFocus.current
    if (back?.isConnected) requestAnimationFrame(() => back.focus())
  }, [])
  const closeLegend = useCallback(() => {
    setPanel(null)
    const back = returnFocus.current
    if (back?.isConnected) requestAnimationFrame(() => back.focus())
  }, [])
  const tapBackground = useCallback(() => {
    if (panel === 'legend') closeLegend()
    else if (taskAt) closeTasks()
    else closeSheet()
  }, [panel, closeLegend, taskAt, closeTasks, closeSheet])

  if (photo) {
    const selected = mapZones?.find((z) => z.id === selectedId)
    const empty = plots.data?.length === 0
    const failed = (plots.isError && !plots.data) || (zones.isError && !zones.data)
    // today's dry zones in the chosen plot (or all), most overdue first
    const dry = (zones.data ?? [])
      .filter((z) => (!chosenPlot || z.plot_id === chosenPlot.id) && zoneStatus(z, today) === 'needs-water')
      .sort(byNeed(today))
    const fitShapes = chosenPlot ? [chosenPlot.geom] : (plots.data ?? []).map((p) => p.geom)
    // while drawing, every outline is shown (to see what the new one may overlap) and no pins (taps place corners);
    // while painting, every zone (they are what is tapped) and no pins
    const show: MapLayers = draft ? { plots: true, zones: true, tasks: false } : paint ? { ...layers, zones: true, tasks: false } : layers
    const zoneById = new Map((zones.data ?? []).map((z) => [z.id, z]))
    const painted = paint ? paint.zones.flatMap((id) => zoneById.get(id) ?? []) : []
    const stepping = step && paint !== null && (paint.tool === 'planting' || paint.tool === 'sowing')
    // the strip of map above the second step shows the painted zones: fitted when the step opens and again once the
    // step has its height (a new number each time; 0 is no fit)
    const stepFit = stepping ? stepOpened * 10_000 + (dockHeight ?? 0) : 0
    const paintedIds = paint ? new Set(paint.zones) : undefined
    // a zone's pin goes by its blob (the blob is placed clear of smaller zones inside it)
    const spots = show.tasks
      ? taskSpots(tasks.data ?? [], plots.data ?? [], zones.data ?? []).map((s) => {
          const at = s.zone && marks.get(s.zone.id)?.at
          return at ? { ...s, at } : s
        })
      : []
    const hidden = (Object.keys(layers) as (keyof MapLayers)[]).filter((k) => !layers[k]).length
    const sheetOpen = Boolean(selected) || taskAt !== null
    const formProps = {
      painted,
      allZones: zones.data ?? [],
      plots: plots.data ?? [],
      tasks: tasks.data ?? [],
      today,
      busy: logEntry.busy,
      error: logEntry.error,
      onSave: logEntry.submit,
    }
    return (
      <div
        className={`fieldmap-page${paint ? ' is-painting' : ''}${stepping ? ' is-stepping' : ''}`}
        style={dockHeight !== null ? ({ '--dock-h': `${dockHeight}px` } as CSSProperties) : undefined}
      >
        <h1 className="visually-hidden">Mapa do terreno</h1>
        <FieldMap key={`${photo.width}x${photo.height}`} photo={photo} zoomPosition="topright">
          <FieldLayers
            plots={show.plots ? (plots.data ?? []).filter((p) => !(draft?.kind === 'plot' && p.id === draft.id)) : []}
            // with zones switched off, the one whose sheet is open still shows
            zones={(mapZones ?? []).filter(
              (z) => !(draft?.kind === 'zone' && z.id === draft.id) && (show.zones || z.id === selectedId),
            )}
            today={statusDay}
            selectedId={draft || paint ? null : selectedId}
            centreSelected={centreSelected}
            painted={paintedIds}
            paintTool={paint?.tool ?? null}
            // on the second step the map only shows what is painted (← goes back to painting)
            onSelectZone={draft || stepping ? undefined : paint ? paintZone : tapZone}
            onSelectPlot={draft || paint ? undefined : (p) => navigate(`/plots/${p.id}`)}
            onBackgroundClick={draft || paint ? undefined : tapBackground}
            interactive={!draft}
          />
          {spots.length > 0 && <TaskPins spots={spots} selectedKey={taskAt} onPick={pickTasks} />}
          <FitTo shapes={fitShapes} request={fitRequest} pad={fitPad} />
          {/* a jump: the map has just changed its size under the confirmation */}
          <FitTo shapes={fitShapes} request={paintEnded} pad={fitPad} animate={false} />
          <FitTo shapes={painted.map((z) => z.geom)} request={stepFit} pad={STEP_PAD} animate={false} />
          {draft && (
            <DrawLayer
              corners={draft.corners}
              readOnly={draft.step === 'details'}
              valid={checkDraft(draft, plots.data ?? [], zones.data ?? []).ok || draft.corners.length < 3}
              liveValid={(c) => c.length < 3 || checkDraft({ ...draft, corners: c }, plots.data ?? [], zones.data ?? []).ok}
              selected={draft.selectedCorner}
              onSelect={(i) => setDraft({ ...draft, selectedCorner: i })}
              onChange={(corners) => setDraft(withCorners(draft, corners))}
            />
          )}
        </FieldMap>
        {!draft && !paint && (
        <div className="map-overlay map-overlay--bottom-left">
          <div className="row">
            {/* what is shown and what the colours mean, in one panel: two buttons stay clear of “Desenhar” on a phone */}
            <button
              type="button"
              className="map-btn"
              aria-expanded={panel === 'layers'}
              aria-controls="map-layers"
              aria-label={hidden > 0 ? `Camadas, ${hidden} ${hidden === 1 ? 'escondida' : 'escondidas'}` : undefined}
              onClick={() => setPanel((p) => (p === 'layers' ? null : 'layers'))}
            >
              Camadas
              {hidden > 0 && <span className="map-btn__dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="map-btn"
              aria-expanded={panel === 'zones'}
              aria-controls="map-zone-list"
              onClick={() => setPanel((p) => (p === 'zones' ? null : 'zones'))}
            >
              Zonas
            </button>
          </div>
          {panel === 'layers' && (
            <div id="map-layers" className="map-panel map-panel--scroll">
              <fieldset className="layers">
                <legend>Mostrar no mapa</legend>
                {(Object.keys(LAYER_LABEL) as (keyof MapLayers)[]).map((k) => (
                  <label key={k} className="layers__opt">
                    <input
                      type="checkbox"
                      checked={layers[k]}
                      onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })}
                    />
                    {LAYER_LABEL[k]}
                  </label>
                ))}
              </fieldset>
              <AsOfControl asOf={viewing} today={today} onChange={setAsOf} />
            </div>
          )}
          {panel === 'zones' && (
            <div className="map-panel map-panel--scroll">
              <ZoneList
                id="map-zone-list"
                plots={plots.data ?? []}
                zones={zones.data ?? []}
                today={today}
                onPick={(z) => {
                  setPanel(null)
                  select(z, true)
                }}
              />
            </div>
          )}
        </div>
        )}
        {paint && !draft && !stepping && (
          <div className="map-top">
            <PaintBanner
              paint={paint}
              onCancel={() => {
                setPaint(null)
                if (!logEntry.busy) logEntry.clear()
              }}
              onTakeLast={() => setPaint(takeLast(paint))}
            />
          </div>
        )}
        {!draft && !paint && (
          <div className="map-top">
            <div className="map-top__row">
              <PlotSwitcher plots={plots.data ?? []} value={chosenPlot ? chosenPlot.id : 'all'} onChange={choosePlot} />
            </div>
            {/* a past day replaces the dry-zones banner (which is about today): which day, and the way back */}
            {viewing ? (
              <AsOfBanner asOf={viewing} today={today} loading={!pastExact} failed={pastFailed} onToday={() => setAsOf(null)} />
            ) : (
              // not over the zone's sheet (it centres its zone above), nor over the error note
              !sheetOpen && !failed && <DryBanner zones={dry} onWater={(zs) => startPainting(startPaint('watering', zs.map((z) => z.id)))} />
            )}
          </div>
        )}
        {failed && (
          <div className="map-overlay map-overlay--top note warn" role="alert">
            {friendlyError(plots.error ?? zones.error)}{' '}
            <button
              type="button"
              className="btn"
              onClick={() => {
                void plots.refetch()
                void zones.refetch()
              }}
            >
              Tentar outra vez
            </button>
          </div>
        )}
        {empty && !sheetOpen && !draft && (
          <p className="map-overlay map-overlay--top note">Ainda não há parcelas. Toca em “Desenhar” para marcar a primeira.</p>
        )}
        {/* always present, so screen readers hear each new message */}
        <output className="map-overlay map-overlay--toast map-toast-region" aria-live="polite">
          {toast && (
            <span key={toast.n} className="map-toast">
              {toast.text}
              {toast.undo && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="map-toast__undo"
                    onClick={() => {
                      toast.undo?.run()
                      say(toast.undo?.done ?? 'Registo anulado.')
                    }}
                  >
                    Anular
                  </button>
                </>
              )}
            </span>
          )}
        </output>
        {selected && !draft && (
          <ZoneSheet
            zone={selected}
            plot={plots.data?.find((p) => p.id === selected.plot_id)}
            today={statusDay}
            asOf={pastState ? statusDay : undefined}
            onClose={closeSheet}
          >
            {/* looking back: logging and editing still act on today, so they say so */}
            {pastState && <p className="muted">O que registares ou editares fica com o dia de hoje.</p>}
            <div className="row form__actions">
              {/* the tools with this zone painted; picking one keeps it */}
              <button type="button" className="btn btn-primary" onClick={() => startPainting(startPaint(null, [selected.id]))}>
                <Icon name="add" /> {pastState ? 'Registar hoje' : 'Registar'}
              </button>
              <Link className="btn" to={`/zones/${selected.id}`}>
                Histórico e tarefas
              </Link>
              <button type="button" className="btn" onClick={() => startDraft(editDraft('zone', selected))}>
                <Icon name="edit" /> {pastState ? 'Editar a zona hoje' : 'Editar a zona'}
              </button>
            </div>
          </ZoneSheet>
        )}
        {taskAt && !selected && !draft && (
          <TaskSheet
            // ticked tasks stay listed until the sheet closes or another pin is tapped
            key={taskAt}
            at={taskAt}
            tasks={tasks.data ?? []}
            plots={plots.data ?? []}
            zones={zones.data ?? []}
            today={today}
            onClose={closeTasks}
          />
        )}
        {draft && (
          <ShapeEditor
            draft={draft}
            setDraft={setDraft}
            plots={plots.data ?? []}
            zones={zones.data ?? []}
            metresPerUnit={field.data?.metres_per_unit ?? null}
            onDone={finishDraft}
          />
        )}
        {/* stays while the legend is open (under its sheet), so focus can come back to it */}
        {!draft && !paint && !sheetOpen && !menuOpen && (
          <div className="map-overlay map-overlay--bottom-right">
            <button
              type="button"
              className="map-btn"
              onClick={(e) => {
                returnFocus.current = e.currentTarget
                setPanel('legend')
              }}
            >
              Legenda
            </button>
          </div>
        )}
        {panel === 'legend' && !draft && !sheetOpen && <LegendSheet onClose={closeLegend} />}
        {!draft && !paint && !sheetOpen && !menuOpen && panel !== 'legend' && (
          <button type="button" className="fab" onClick={() => setMenuOpen(true)}>
            <Icon name="add" /> Desenhar
          </button>
        )}
        {!draft && (
          <div ref={dockRef} className={`paint-dock${paint ? ' paint-dock--painting' : ''}${stepping ? ' paint-dock--step' : ''}`}>
            {!stepping && <PaintTools paint={paint} onPick={pickTool} />}
            {paint && (
              <>
                {/* the zones without aiming at the photo */}
                {!stepping && (
                  <PaintZoneList
                    // the plot the map is about first
                    plots={[...(plots.data ?? [])].sort((a, b) => Number(b.id === chosenPlot?.id) - Number(a.id === chosenPlot?.id))}
                    zones={zones.data ?? []}
                    painted={paintedIds ?? new Set()}
                    onToggle={paintZone}
                  />
                )}
                {painted.length === 0 || paint.tool === null ? (
                  <p className="paint-dock__hint">{paint.tool ? HINT[paint.tool] : 'Escolhe o que fizeste nestas zonas.'}</p>
                ) : paint.tool === 'watering' ? (
                  <QuickLogForm type="watering" key={paintRun} {...formProps} />
                ) : paint.tool === 'other' ? (
                  <OtherLogForm key={paintRun} {...formProps} />
                ) : (
                  <>
                    {!stepping && (
                      <button
                        type="button"
                        ref={continueBtn}
                        className="btn btn-primary btn-big btn-block paint-dock__next"
                        onClick={() => {
                          setStep(true)
                          setStepOpened((n) => n + 1)
                        }}
                      >
                        Continuar com {painted.length === 1 ? '1 zona' : `${painted.length} zonas`}
                      </button>
                    )}
                    {/* kept while painting (hidden), so going back and forth keeps what was typed */}
                    <PlantSowForm
                      key={`${paintRun}-${paint.tool}`}
                      type={paint.tool}
                      hidden={!stepping}
                      {...formProps}
                      onBack={() => {
                        setStep(false)
                        requestAnimationFrame(() => continueBtn.current?.focus())
                      }}
                    />
                  </>
                )}
              </>
            )}
          </div>
        )}
        {menuOpen && (
          <DrawMenu
            plots={plots.data ?? []}
            onPick={startDraft}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </div>
    )
  }
  return (
    <div className="page">
      <h1 className="visually-hidden">Mapa do terreno</h1>
      {field.isPending && field.fetchStatus === 'paused' && (
        <p className="note">Sem rede. O mapa aparece assim que houver rede.</p>
      )}
      {field.isPending && field.fetchStatus !== 'paused' && <p className="muted">A carregar o mapa…</p>}
      {field.isError && (
        <div className="note warn" role="alert">
          {friendlyError(field.error)}{' '}
          <button type="button" className="btn" onClick={() => void field.refetch()}>
            Tentar outra vez
          </button>
        </div>
      )}
      {field.data && !photo && (
        <p className="note">
          O terreno não tem fotografia. <Link to="/field">Abrir Configurar o terreno</Link>
        </p>
      )}
      {field.data === null && (
        <div className="welcome card">
          <h2>Bem-vindo ao Forest</h2>
          <p>Começa por acrescentar uma fotografia do teu terreno. Tudo o que plantas, semeias e regas fica desenhado nela.</p>
          <Link className="btn btn-primary" to="/field">
            Configurar o teu terreno
          </Link>
        </div>
      )}
    </div>
  )
}
