import { useId, useState } from 'react'
import { zoneName, type Plot, type Zone } from '../api/plots'
import { PAINT_TOOLS, type Paint, type PaintTool } from '../map/paint'
import type { IconName } from './icons'
import { Icon } from './Icon'
import { ZoneCode } from './ZoneCode'

const TOOL: Record<PaintTool, { label: string; icon: IconName; doing: string; where: string }> = {
  watering: { label: 'Regar', icon: 'water', doing: 'A regar', where: 'Toca nas zonas que regaste' },
  planting: { label: 'Plantar', icon: 'plant', doing: 'A plantar', where: 'Toca nas zonas onde plantaste' },
  sowing: { label: 'Semear', icon: 'sow', doing: 'A semear', where: 'Toca nas zonas onde semeaste' },
  other: { label: 'Outro', icon: 'other', doing: 'Outro trabalho em', where: 'Toca nas zonas onde trabalhaste' },
}

const zonas = (n: number) => (n === 1 ? '1 zona' : `${n} zonas`)

/** The tools at the bottom of the map: Regar, Plantar, Semear, Outro. While painting, the chosen one is pressed. */
export function PaintTools({ paint, onPick }: { paint: Paint | null; onPick: (t: PaintTool) => void }) {
  return (
    <fieldset className={`tools${paint ? ' tools--painting' : ''}`}>
      <legend className="visually-hidden">Registar o que fizeste</legend>
      {PAINT_TOOLS.map((t) => (
        <button
          key={t}
          type="button"
          className={`tool tool--${t}`}
          aria-pressed={paint ? paint.tool === t : undefined}
          onClick={() => onPick(t)}
        >
          <span className="tool__disc">
            <Icon name={TOOL[t].icon} size={28} />
          </span>
          {TOOL[t].label}
        </button>
      ))}
    </fieldset>
  )
}

/** On top of the map while painting: what is painted, ✕ to leave without saving, "Tirar a última". */
export function PaintBanner({ paint, onCancel, onTakeLast }: { paint: Paint; onCancel: () => void; onTakeLast: () => void }) {
  const n = paint.zones.length
  const title = paint.tool
    ? n === 0
      ? TOOL[paint.tool].label
      : `${TOOL[paint.tool].doing} ${zonas(n)}`
    : `${zonas(n)} ${n === 1 ? 'escolhida' : 'escolhidas'}`
  const hint =
    n === 0
      ? paint.tool
        ? TOOL[paint.tool].where
        : 'Toca nas zonas onde trabalhaste'
      : paint.tool
        ? 'Toca noutra zona para a juntar ou na mesma para a tirar'
        : 'Escolhe em baixo o que fizeste'
  return (
    <div className={`paint-banner paint-banner--${paint.tool ?? 'none'}`}>
      <button type="button" className="paint-banner__close" onClick={onCancel} aria-label="Cancelar e voltar ao mapa sem guardar">
        <Icon name="close" />
      </button>
      <output className="paint-banner__text">
        <b>{title}</b>
        <span className="paint-banner__hint">{hint}</span>
      </output>
      {n > 0 && (
        <button type="button" className="btn paint-banner__last" onClick={onTakeLast}>
          Tirar a última
        </button>
      )}
    </div>
  )
}

/** "Escolher da lista": every zone as a checkbox, by plot, to paint without aiming at the photo. */
export function PaintZoneList({
  plots,
  zones,
  painted,
  onToggle,
}: {
  plots: Plot[]
  zones: Zone[]
  painted: ReadonlySet<string>
  onToggle: (z: Zone) => void
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const byName = (a: Zone, b: Zone) => zoneName(a).localeCompare(zoneName(b), undefined, { numeric: true, sensitivity: 'base' })
  return (
    <>
      <button type="button" className="btn-link paint-list__toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        {open ? 'Esconder a lista' : 'Escolher da lista'}
      </button>
      {open && (
        <div id={id} className="paint-list">
          {zones.length === 0 && <p className="muted">Ainda não há zonas.</p>}
          {plots.map((p) => {
            const own = zones.filter((z) => z.plot_id === p.id).sort(byName)
            if (own.length === 0) return null
            return (
              <fieldset key={p.id} className="paint-list__plot">
                <legend className="place">{p.name}</legend>
                {own.map((z) => (
                  <label key={z.id} className="zone-check">
                    <input type="checkbox" checked={painted.has(z.id)} onChange={() => onToggle(z)} />
                    <span>
                      <ZoneCode zone={z} /> <span className="place">{zoneName(z)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )
          })}
        </div>
      )}
    </>
  )
}
