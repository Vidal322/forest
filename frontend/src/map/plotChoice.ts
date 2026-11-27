/** Which plot the map is about: a plot's id, or every plot (remembered on the phone). */
export type PlotChoice = string | 'all'

/** The stored choice, or every plot for anything missing or unreadable. */
export function parsePlotChoice(stored: unknown): PlotChoice {
  return typeof stored === 'string' && stored !== '' ? stored : 'all'
}
