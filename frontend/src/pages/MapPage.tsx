import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null)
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

  // short confirmations ("Parcela 1 acrescentada.") fade after a few seconds
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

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
    // while drawing, every outline is shown (to see what the new one may overlap) and no pins (taps place corners)
    const show: MapLayers = draft ? { plots: true, zones: true, tasks: false } : layers
    // a zone's pin goes by its blob (the blob is placed clear of smaller zones inside it)
    const spots = show.tasks
      ? taskSpots(tasks.data ?? [], plots.data ?? [], zones.data ?? []).map((s) => {
          const at = s.zone && marks.get(s.zone.id)?.at
          return at ? { ...s, at } : s
        })
      : []
    const hidden = (Object.keys(layers) as (keyof MapLayers)[]).filter((k) => !layers[k]).length
    const sheetOpen = Boolean(selected) || taskAt !== null
    return (
      <div className="fieldmap-page">
        <h1 className="visually-hidden">Mapa do terreno</h1>
        <FieldMap key={`${photo.width}x${photo.height}`} photo={photo} zoomPosition="topright">
          <FieldLayers
            plots={show.plots ? (plots.data ?? []).filter((p) => !(draft?.kind === 'plot' && p.id === draft.id)) : []}
            // with zones switched off, the one whose sheet is open still shows
            zones={(mapZones ?? []).filter(
              (z) => !(draft?.kind === 'zone' && z.id === draft.id) && (show.zones || z.id === selectedId),
            )}
            today={statusDay}
            selectedId={draft ? null : selectedId}
            centreSelected={centreSelected}
            onSelectZone={draft ? undefined : tapZone}
            onSelectPlot={draft ? undefined : (p) => navigate(`/plots/${p.id}`)}
            onBackgroundClick={draft ? undefined : tapBackground}
            interactive={!draft}
          />
          {spots.length > 0 && <TaskPins spots={spots} selectedKey={taskAt} onPick={pickTasks} />}
          <FitTo shapes={fitShapes} request={fitRequest} />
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
        {!draft && (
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
        {!draft && (
          <div className="map-top">
            <div className="map-top__row">
              <PlotSwitcher plots={plots.data ?? []} value={chosenPlot ? chosenPlot.id : 'all'} onChange={choosePlot} />
            </div>
            {/* a past day replaces the dry-zones banner (which is about today): which day, and the way back */}
            {viewing ? (
              <AsOfBanner asOf={viewing} today={today} loading={!pastExact} failed={pastFailed} onToday={() => setAsOf(null)} />
            ) : (
              // not over the zone's sheet (it centres its zone above), nor over the error note
              !sheetOpen && !failed && <DryBanner zones={dry} />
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
              <Link className="btn btn-primary" to={`/log?zone=${selected.id}`}>
                <Icon name="add" /> {pastState ? 'Registar hoje' : 'Registar'}
              </Link>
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
        {!draft && !sheetOpen && !menuOpen && (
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
        {!draft && !sheetOpen && !menuOpen && panel !== 'legend' && (
          <button type="button" className="fab" onClick={() => setMenuOpen(true)}>
            <Icon name="add" /> Desenhar
          </button>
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
