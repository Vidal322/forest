import { useId } from 'react'
import type { FieldPhoto } from './FieldMap'
import { zoneCode, zoneName, type Zone } from '../api/plots'
import { STATUS_LABEL, type ZoneStatus } from '../domain/zoneStatus'
import { DRY_COLOR, OUTLINE_COLOR, STATUS_COLOR } from '../map/colors'
import type { FramePoint } from '../map/frame'
import { openRing } from '../map/geometry'
import { cropBox } from '../map/crop'
import { zoneMarks } from '../map/marks'

const ring = (z: Zone) => openRing(z.geom.coordinates[0] ?? []) as readonly FramePoint[]
const points = (r: readonly FramePoint[]) => r.map(([x, y]) => `${x},${y}`).join(' ')

/**
 * The zone on the field photo, as on the map: its outline (hatched in orange when it needs water), its code in a
 * paint blob coloured by status, and the neighbouring zones' outlines faintly. A still picture (no zoom), drawn as
 * SVG over the photo; with no photo, the shapes alone on a soil colour.
 */
export function ZonePhoto({ zone, zones, status, photo }: { zone: Zone; zones: readonly Zone[]; status: ZoneStatus; photo: FieldPhoto | null }) {
  const hatch = useId()
  const mine = ring(zone)
  if (mine.length < 3) return null
  const box = cropBox(mine)
  const neighbours = zones.filter((z) => z.id !== zone.id && z.plot_id === zone.plot_id)
  const at = zoneMarks([zone, ...neighbours]).get(zone.id)?.at ?? mine[0]!
  const dry = status === 'needs-water'
  // the blob keeps one size on screen whatever the zone's size: a share of the crop's width
  const rx = box.w * 0.058
  const img = photo?.image
  const t = img?.affine
  return (
    <svg
      className="zone-photo"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={`Fotografia da zona ${zoneName(zone)}, marcada como ${STATUS_LABEL[status].toLowerCase()}`}
    >
      <defs>
        <pattern id={hatch} width={rx * 0.45} height={rx * 0.45} patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">
          <path d={`M0 0V${rx * 0.45}`} stroke={DRY_COLOR} strokeWidth={rx * 0.13} strokeOpacity="0.85" />
        </pattern>
      </defs>
      {photo &&
        (img && t ? (
          <image
            href={photo.url}
            width={img.width}
            height={img.height}
            preserveAspectRatio="none"
            transform={`matrix(${t[0]} ${t[3]} ${t[1]} ${t[4]} ${t[2]} ${t[5]})`}
          />
        ) : (
          <image href={photo.url} width={photo.width} height={photo.height} preserveAspectRatio="none" />
        ))}
      {neighbours.map((z) => (
        <polygon key={z.id} points={points(ring(z))} fill="none" stroke={OUTLINE_COLOR} strokeWidth="1.5" strokeOpacity="0.7" vectorEffect="non-scaling-stroke" />
      ))}
      <polygon
        points={points(mine)}
        fill={dry ? `url(#${hatch})` : 'none'}
        stroke={dry ? DRY_COLOR : OUTLINE_COLOR}
        strokeWidth="3"
        vectorEffect="non-scaling-stroke"
      />
      <ellipse cx={at[0]} cy={at[1]} rx={rx} ry={rx * 0.78} fill={STATUS_COLOR[status]} />
      <text
        x={at[0]}
        y={at[1]}
        dy="0.35em"
        textAnchor="middle"
        fontFamily="Atkinson Hyperlegible Next, sans-serif"
        fontWeight="700"
        fontSize={rx * (zone.code ? 0.78 : 0.6)}
        fill="#1F1A12"
      >
        {zoneCode(zone)}
      </text>
    </svg>
  )
}
