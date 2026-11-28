import { Navigate, useSearchParams } from 'react-router'
import { paintLink } from '../map/paint'

/**
 * `/log` was the old log page; logging now lives in the map's tools. Old bookmarks and links
 * (`/log?zone=<id>&zone=…`) open the map with the water tool and those zones painted.
 */
export function LogRedirect() {
  const [params] = useSearchParams()
  return <Navigate to={paintLink('watering', params.getAll('zone'))} replace />
}
