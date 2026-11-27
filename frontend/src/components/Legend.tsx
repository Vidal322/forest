import type { CSSProperties } from 'react'
import { STATUS_LABEL, type ZoneStatus } from '../domain/zoneStatus'
import { DRY_COLOR, PAINT_FILL, STATUS_COLOR } from '../map/colors'

const ORDER: ZoneStatus[] = ['needs-water', 'watered', 'planted', 'sown', 'unsown', 'path']

/** A small piece of photo with a zone outline drawn on it, for the legend. */
function Patch({ outline, fill, dash, hatch }: { outline: string; fill?: string; dash?: string; hatch?: boolean }) {
  return (
    <svg className="legend__patch" width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" focusable="false">
      <rect width="40" height="28" rx="6" fill="#4F5A36" />
      {hatch && (
        <g stroke={DRY_COLOR} strokeWidth="3" strokeOpacity="0.85">
          <path d="M2 30L22 -2M12 30L32 -2M22 30L42 -2M-8 30L12 -2" />
        </g>
      )}
      <rect
        x="5"
        y="5"
        width="30"
        height="18"
        rx="2"
        fill={fill ?? 'none'}
        fillOpacity={fill ? 0.6 : undefined}
        stroke={outline}
        strokeWidth={hatch ? 3 : 2}
        strokeDasharray={dash}
        strokeLinecap="round"
      />
    </svg>
  )
}

/** What the marks on the map mean: blobs, hatching, outlines, painted fills and task pins. */
export function Legend({ id }: { id?: string }) {
  return (
    <div className="legend" id={id}>
      <p className="legend__lead legend__lead--first">Cada zona tem o seu código numa mancha de tinta. A cor da mancha diz como está a zona:</p>
      <ul className="legend__list" aria-label="Cores das manchas">
        {ORDER.map((s) => (
          <li key={s}>
            <span className="legend__blob" style={{ '--paint': STATUS_COLOR[s] } as CSSProperties} aria-hidden="true">
              Z1
            </span>
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ul>
      <ul className="legend__list" aria-label="Contornos">
        <li>
          <Patch outline={DRY_COLOR} hatch />
          Riscas cor de laranja: zona por regar
        </li>
        <li>
          <Patch outline="#FFFFFF" />
          Contorno branco: zona
        </li>
        <li>
          <Patch outline="#FFFFFF" dash="5 4" />
          Contorno tracejado: zona sobre outra maior
        </li>
        <li>
          <Patch outline="#FFFFFF" dash="1 5" />
          Pontilhado: limite da parcela
        </li>
      </ul>
      <p className="legend__lead">Quando registas, as zonas em que tocas ficam pintadas:</p>
      <ul className="legend__list" aria-label="Zonas pintadas">
        <li>
          <Patch outline="#FFFFFF" fill={PAINT_FILL.watering} />
          Azul: regar
        </li>
        <li>
          <Patch outline="#FFFFFF" fill={PAINT_FILL.planting} />
          Verde: plantar
        </li>
        <li>
          <Patch outline="#FFFFFF" fill={PAINT_FILL.sowing} />
          Amarelo: semear
        </li>
      </ul>
      <ul className="legend__list" aria-label="Tarefas">
        <li>
          <span className="legend__pin" aria-hidden="true" />
          Tarefa por fazer
        </li>
      </ul>
    </div>
  )
}
