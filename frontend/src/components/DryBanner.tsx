import { Link } from 'react-router'
import { zoneName, type Zone } from '../api/plots'
import { Icon } from './Icon'

/** How many names the banner lists before "e mais N". */
const NAMES_SHOWN = 3

/**
 * On top of the map: "2 zonas por regar: Faixa oeste, Clareira". Opens the log with those zones chosen.
 * Nothing when no zone is dry.
 */
export function DryBanner({ zones }: { zones: Zone[] }) {
  if (zones.length === 0) return null
  const n = zones.length
  const shown = zones.slice(0, NAMES_SHOWN)
  const rest = n - shown.length
  const to = `/log?${zones.map((z) => `zone=${encodeURIComponent(z.id)}`).join('&')}`
  return (
    <Link className="dry-banner" to={to}>
      <Icon className="dry-banner__icon" name="dry" size={22} />
      <span>
        <b>{n === 1 ? '1 zona por regar' : `${n} zonas por regar`}:</b>{' '}
        <span className="dry-banner__names">
          {shown.map((z, i) => (
            <span key={z.id}>
              {i > 0 && (i === shown.length - 1 && rest === 0 ? ' e ' : ', ')}
              <span className="place">{zoneName(z)}</span>
            </span>
          ))}
          {rest > 0 && ` e mais ${rest}`}.
        </span>{' '}
        <span className="dry-banner__hint">Toca para registar a rega.</span>
      </span>
    </Link>
  )
}
