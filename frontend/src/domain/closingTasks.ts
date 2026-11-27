import type { ActivityType } from '../api/activities'
import type { Zone } from '../api/plots'
import { isOpen, type Task, type TaskKind } from '../api/tasks'

/** The kind of open task this work usually finishes: ticked for closing by default. */
export const CLOSES: Partial<Record<ActivityType, TaskKind>> = {
  watering: 'water',
  sowing: 'sow',
  planting: 'plant',
  fertilizing: 'fertilize',
}

/**
 * The open tasks a log entry on these zones can close (on the zones or on their plots), the kind this work finishes
 * first, and whether each is ticked by default: only a task of that kind, and a plot-wide one only when every zone of
 * its plot was worked.
 */
export function closableTasks(tasks: Task[], allZones: Zone[], chosenIds: ReadonlySet<string>, type: ActivityType) {
  const chosenPlots = new Set(allZones.filter((z) => chosenIds.has(z.id)).map((z) => z.plot_id))
  const closes = CLOSES[type]
  const list = tasks
    .filter((t) => isOpen(t) && (t.zone_id ? chosenIds.has(t.zone_id) : t.plot_id !== null && chosenPlots.has(t.plot_id)))
    .sort((a, b) => Number(b.kind === closes) - Number(a.kind === closes))
  const wholePlot = (plotId: string) => allZones.every((z) => z.plot_id !== plotId || chosenIds.has(z.id))
  const tickedByDefault = (t: Task) => t.kind === closes && (t.zone_id !== null || (t.plot_id !== null && wholePlot(t.plot_id)))
  return { list, tickedByDefault }
}
