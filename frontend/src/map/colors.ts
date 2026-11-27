import type { ZoneStatus } from '../domain/zoneStatus'

// The paint colours on the photo, as the --paint-* tokens in styles.css (Leaflet paths need real colours).
export const STATUS_COLOR: Record<ZoneStatus, string> = {
  'needs-water': '#F26B1D',
  watered: '#6FB2F2',
  planted: '#9BD06A',
  sown: '#F2D14A',
  unsown: '#FFFFFF',
  path: '#B8B4A8',
}

/** Zone outlines on the photo. */
export const OUTLINE_COLOR = '#FFFFFF'
/** Dry zones: outline and hatching in marking orange. */
export const DRY_COLOR = '#F26B1D'
/** Plot outlines: a dotted white line. */
export const PLOT_COLOR = '#FFFFFF'

/** Zones painted while logging (water, plant, sow), at 55–60 % on the photo. */
export const PAINT_FILL = {
  watering: '#2D7FE0',
  planting: '#3E8E3A',
  sowing: '#F2D14A',
} as const
