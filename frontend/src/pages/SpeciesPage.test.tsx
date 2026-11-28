import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Species } from '../api/species'
import type { SpeciesStats } from '../api/stats'
import { fakeApi } from '../test/fakeApi'
import { SAVED_ON_PHONE } from '../api/outbox'
import { renderApp } from '../test/render'

const suber: Species = {
  id: '11111111-1111-4111-8111-111111111111',
  scientific_name: 'Quercus suber',
  common_name: 'sobreiro',
  notes: null,
  created_at: '2026-11-22T10:00:00Z',
  updated_at: '2026-11-22T10:00:00Z',
}

/** A fake species API backed by an array, like the real one (PUT by id, soft delete). */
function speciesApi(initial: Species[] = [], stats?: SpeciesStats[]) {
  let db = [...initial]
  return fakeApi({
    ...(stats && { 'GET /api/species-stats': () => ({ status: 200, body: stats }) }),
    'GET /api/species': () => ({ status: 200, body: db }),
    'PUT /api/species/[^/]+': ({ path, body }) => {
      const id = path.split('/').pop()!
      const input = body as Omit<Species, 'id' | 'updated_at'>
      const clash = db.find((s) => s.id !== id && s.scientific_name.toLowerCase() === input.scientific_name.toLowerCase())
      if (clash) return { status: 409, body: { error: { code: 'duplicate', field: 'scientific_name' } } }
      const existed = db.some((s) => s.id === id)
      const saved = { id, ...input, updated_at: '2026-11-22T12:00:00Z' }
      db = [...db.filter((s) => s.id !== id), saved]
      return { status: existed ? 200 : 201, body: saved }
    },
    'DELETE /api/species/[^/]+': ({ path }) => {
      const id = path.split('/').pop()
      db = db.filter((s) => s.id !== id)
      return { status: 204 }
    },
  })
}

describe('SpeciesPage', () => {
  it('invites you to add the first species when the catalogue is empty', async () => {
    speciesApi()
    renderApp('/species')
    expect(await screen.findByText('Ainda não há espécies.')).toBeInTheDocument()
  })

  it('adds a species with an id made on the device', async () => {
    const api = speciesApi()
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: /acrescentar espécie/i }))
    await userEvent.type(screen.getByLabelText('Nome científico'), '  Arbutus unedo ')
    await userEvent.type(screen.getByLabelText(/nome comum/i), 'medronheiro')
    await userEvent.click(screen.getByRole('button', { name: 'Acrescentar' }))

    expect(await screen.findByText('Espécie acrescentada: Arbutus unedo.')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Espécies' })
    expect(within(list).getByText('Arbutus unedo')).toBeInTheDocument()
    const put = api.calls.find((c) => c.method === 'PUT')!
    expect(put.path).toMatch(/^\/api\/species\/[0-9a-f-]{36}$/)
    expect(put.body).toEqual({ scientific_name: 'Arbutus unedo', common_name: 'medronheiro', notes: null })
  })

  it('shows a duplicate name next to the field and keeps what you typed', async () => {
    speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: /acrescentar espécie/i }))
    await userEvent.type(screen.getByLabelText('Nome científico'), 'quercus SUBER')
    await userEvent.click(screen.getByRole('button', { name: 'Acrescentar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('O nome científico já está a ser usado')
    expect(screen.getByLabelText('Nome científico')).toHaveValue('quercus SUBER')
    expect(screen.getByLabelText('Nome científico')).toHaveAttribute('aria-invalid', 'true')
    // the list did not keep the rejected entry
    expect(within(screen.getByRole('list', { name: 'Espécies' })).getAllByRole('listitem')).toHaveLength(1)
  })

  it('edits a species by tapping it', async () => {
    const api = speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Quercus suber' }))
    const common = screen.getByLabelText(/nome comum/i)
    await userEvent.clear(common)
    await userEvent.type(common, 'sobreiro (cork oak)')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText('sobreiro (cork oak)')).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'PUT')?.path).toBe(`/api/species/${suber.id}`)
  })

  it('asks before deleting, then removes it', async () => {
    speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Quercus suber' }))
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }))
    expect(screen.getByRole('group', { name: 'Confirmar que apagas' })).toHaveTextContent('continuam com ela')
    await userEvent.click(within(screen.getByRole('group', { name: 'Confirmar que apagas' })).getByRole('button', { name: 'Apagar' }))

    expect(await screen.findByText('Espécie apagada: Quercus suber.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Editar Quercus suber' })).not.toBeInTheDocument())
  })

  it('searches by scientific or common name, ignoring accents and case', async () => {
    speciesApi([
      suber,
      { ...suber, id: '22222222-2222-4222-8222-222222222222', scientific_name: 'Castanea sativa', common_name: 'castanheiro' },
    ])
    renderApp('/species')
    const search = await screen.findByRole('searchbox', { name: 'Procurar espécies' })
    await userEvent.type(search, 'CASTANHÉIRO')
    const list = screen.getByRole('list', { name: 'Espécies' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByText('Castanea sativa')).toBeInTheDocument()
  })

  it('says so when the server cannot be reached, with a retry', async () => {
    fakeApi({ 'GET /api/species': () => ({ status: 500, body: { error: { code: 'internal' } } }) })
    renderApp('/species')
    expect(await screen.findByRole('alert')).toHaveTextContent('O servidor teve um problema')
    expect(screen.getByRole('button', { name: 'Tentar outra vez' })).toBeInTheDocument()
  })

  it('checks a blank name on the phone, without calling the server', async () => {
    const api = speciesApi()
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: /acrescentar espécie/i }))
    await userEvent.type(screen.getByLabelText('Nome científico'), '   ')
    await userEvent.click(screen.getByRole('button', { name: 'Acrescentar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escreve o nome científico.')
    expect(screen.getByLabelText('Nome científico')).toHaveFocus()
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('without a connection, keeps the new species on the phone and says so', async () => {
    const api = speciesApi()
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: /acrescentar espécie/i }))
    api.fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/healthz') return new Response('{"status":"ok"}')
      throw new TypeError('Failed to fetch')
    })
    await userEvent.type(screen.getByLabelText('Nome científico'), 'Pinus pinea')
    await userEvent.click(screen.getByRole('button', { name: 'Acrescentar' }))

    expect(await screen.findByText(SAVED_ON_PHONE)).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Espécies' })).getByText('Pinus pinea')).toBeInTheDocument()
    expect(screen.getByText(/1 alteração guardada neste telemóvel/)).toBeInTheDocument()
  })

  it('puts focus back on the Add button after Cancel', async () => {
    speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: /acrescentar espécie/i }))
    expect(screen.getByLabelText('Nome científico')).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /acrescentar espécie/i })).toHaveFocus())
  })

  it('does not open the keyboard when you only tap a species to look at it', async () => {
    speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Quercus suber' }))
    expect(screen.getByLabelText('Nome científico')).not.toHaveFocus()
  })

  it('closes the form when the species was deleted elsewhere', async () => {
    const api = speciesApi([suber])
    renderApp('/species')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Quercus suber' }))
    api.fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === 'PUT') return new Response('{"error":{"code":"deleted"}}', { status: 410 })
      return new Response(String(input) === '/healthz' ? '{"status":"ok"}' : '[]')
    })
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Isto foi apagado entretanto.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar Quercus suber' })).not.toBeInTheDocument()
  })

  it('shows where each species is used: zones, living trees, last sowing and planting', async () => {
    const pinea = { ...suber, id: '22222222-2222-4222-8222-222222222222', scientific_name: 'Pinus pinea', common_name: 'pinheiro-manso' }
    speciesApi(
      [suber, pinea],
      [
        { species_id: suber.id, zone_count: 3, alive_tree_count: 1, last_sown_on: '2024-06-28', last_planted_on: '2024-10-03' },
        { species_id: pinea.id, zone_count: 0, alive_tree_count: 0, last_sown_on: null, last_planted_on: null },
      ],
    )
    renderApp('/species')
    const suberItem = await screen.findByRole('button', { name: 'Editar Quercus suber' })
    await waitFor(() =>
      expect(suberItem).toHaveAccessibleDescription('3 zonas · 1 árvore viva · semeada a 28 jun 2024 · plantada a 3 out 2024'),
    )
    expect(screen.getByRole('button', { name: 'Editar Pinus pinea' })).toHaveAccessibleDescription('Ainda não foi usada')
  })

  it('still lists the species when their usage cannot be loaded', async () => {
    speciesApi([suber]) // no /api/species-stats: 404
    renderApp('/species')
    expect(await screen.findByRole('button', { name: 'Editar Quercus suber' })).toBeInTheDocument()
    expect(screen.queryByText('Ainda não foi usada')).not.toBeInTheDocument()
  })
})
