import { Link } from 'react-router'
import type { Plot } from '../api/plots'
import type { PlotChoice } from '../map/plotChoice'
import { Icon } from './Icon'


/**
 * The map's plot switcher ("Parcela 1", "Todas as parcelas"), with a way to the chosen plot's page.
 * A native picker: big, familiar and quick on a phone.
 */
export function PlotSwitcher({ plots, value, onChange }: { plots: Plot[]; value: PlotChoice; onChange: (v: PlotChoice) => void }) {
  const chosen = plots.find((p) => p.id === value)
  if (plots.length === 0) return null
  return (
    <>
      <label className="plot-switch">
        <span className="visually-hidden">Parcela no mapa</span>
        <select value={chosen ? chosen.id : 'all'} onChange={(e) => onChange(e.target.value)}>
          {[...plots]
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          <option value="all">Todas as parcelas</option>
        </select>
        <Icon className="plot-switch__chevron" name="down" size={16} />
      </label>
      {chosen && (
        <Link className="map-btn map-btn--link" to={`/plots/${chosen.id}`} aria-label={`Abrir ${chosen.name}`} title={`Abrir ${chosen.name}`}>
          <Icon name="next" />
        </Link>
      )}
    </>
  )
}
