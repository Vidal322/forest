import { defineEntity, type SaveVars } from './entity'

export interface Species {
  id: string
  scientific_name: string
  common_name: string | null
  notes: string | null
  /** when it was added: the zone page gives tree symbols in this order */
  created_at: string
  updated_at: string
}

export type SpeciesInput = Pick<Species, 'scientific_name' | 'common_name' | 'notes'>
export type SaveSpeciesVars = SaveVars<SpeciesInput>

export const species = defineEntity<Species, SpeciesInput>({
  name: 'species',
  sort: (a, b) => a.scientific_name.localeCompare(b.scientific_name, undefined, { sensitivity: 'base' }),
  optimistic: (id, input, before) => {
    const now = new Date().toISOString()
    return { id, ...input, created_at: before?.created_at ?? now, updated_at: now }
  },
  alsoRefresh: [['plot-stats'], ['species-stats'], ['planted-stats']],
})

export const speciesKey = species.listKey
export const useSpeciesList = species.useList
export const useSaveSpecies = species.useSave
export const useDeleteSpecies = species.useDelete
