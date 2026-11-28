import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser, Map as LeafletMap, type LatLngBounds } from 'leaflet'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Polygon, Zone } from '../api/plots'
import type { Species } from '../api/species'
import type { Task } from '../api/tasks'
import { addDays, fieldToday } from '../domain/dates'
import { fakeApi } from '../test/fakeApi'
import { testField, testPlot, testZone } from '../test/fixtures'
import { renderApp } from '../test/render'

/** Logging by painting on the map: the water tool. */

const browser = Browser as { any3d: boolean }
const realAny3d = browser.any3d
beforeAll(() => {
  browser.any3d = true
})
afterAll(() => {
  browser.any3d = realAny3d
})

const alto: Zone = { ...testZone, id: '20000000-0000-4000-8000-000000000002', code: 'Z2', label: 'Alto',
  geom: { type: 'Polygon', coordinates: [[[220, 50], [370, 50], [370, 200], [220, 200], [220, 50]]] } }

function task(over: Partial<Task>): Task {
  return {
    id: '40000000-0000-4000-8000-000000000001', plot_id: null, zone_id: testZone.id, title: 'Regar a clareira', description: null,
    kind: 'water', status: 'open', due_on: null, completed_at: null, resolved_by_activity_id: null, version: 1,
    created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', ...over,
  }
}

function paintApi(zones: Zone[] = [testZone, alto], tasks: Task[] = [], species: Species[] = [], more: Parameters<typeof fakeApi>[0] = {}) {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  return fakeApi({
    'GET /api/field': () => ({ status: 200, body: testField }),
    'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
    'GET /api/zones': () => ({ status: 200, body: zones }),
    'GET /api/tasks': () => ({ status: 200, body: tasks }),
    'GET /api/species': () => ({ status: 200, body: species }),
    'GET /api/activities.*': () => ({ status: 200, body: [] }),
    'PUT /api/activities/[^/]+': ({ path, body }) => ({
      status: 201,
      body: { id: path.split('/').pop(), ...(body as object), version: 1, created_at: 'x', updated_at: 'x' },
    }),
    'DELETE /api/activities/[^/]+': () => ({ status: 204 }),
    'PUT /api/tasks/[^/]+': ({ path, body }) => ({
      status: 200,
      body: { ...task({}), ...(body as object), id: path.split('/').pop(), version: 2 },
    }),
    ...more,
  })
}

const blob = (name: RegExp | string) => screen.getByRole('button', { name })
const tools = () => screen.getByRole('group', { name: 'Registar o que fizeste' })
const tool = (name: string) => within(tools()).getByRole('button', { name })
const putsTo = (calls: { method: string; path: string; body: unknown }[], prefix: string) => calls.filter((c) => c.method === 'PUT' && c.path.startsWith(prefix))

describe('painting with the water tool', () => {
  it('paints zones with taps, takes the last one off, and leaves with ✕ without saving', async () => {
    const { calls } = paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    // the tools sit on the map, nothing pressed
    expect(within(tools()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Regar', 'Plantar', 'Semear', 'Outro'])
    expect(tool('Regar')).not.toHaveAttribute('aria-pressed')

    await userEvent.click(tool('Regar'))
    expect(tool('Regar')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Toca nas zonas que regaste')).toBeInTheDocument()
    // the map's other buttons step aside
    expect(screen.queryByRole('button', { name: 'Desenhar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Camadas' })).not.toBeInTheDocument()

    fireEvent.click(blob(/^Z1 Clareira/))
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    expect(screen.getByText('Toca noutra zona para a juntar ou na mesma para a tirar')).toBeInTheDocument()
    expect(blob(/^Z1 Clareira/)).toHaveAttribute('aria-pressed', 'true')
    // painted blue on the photo, no zone sheet
    expect(document.querySelector(`path.map-zone--${testZone.id}`)!.getAttribute('fill')).toBe('#2D7FE0')
    expect(screen.queryByRole('region', { name: 'Clareira' })).not.toBeInTheDocument()

    fireEvent.click(blob(/^Z2 Alto/))
    expect(await screen.findByText('A regar 2 zonas')).toBeInTheDocument()
    // a second tap takes it off
    fireEvent.click(blob(/^Z1 Clareira/))
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    expect(blob(/^Z1 Clareira/)).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(blob(/^Z1 Clareira/))
    await userEvent.click(screen.getByRole('button', { name: 'Tirar a última' }))
    expect(screen.getByText('A regar 1 zona')).toBeInTheDocument()
    expect(blob(/^Z2 Alto/)).toHaveAttribute('aria-pressed', 'true')
    expect(blob(/^Z1 Clareira/)).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar e voltar ao mapa sem guardar' }))
    expect(screen.queryByText(/A regar/)).not.toBeInTheDocument()
    expect(tool('Regar')).not.toHaveAttribute('aria-pressed')
    expect(blob(/^Z2 Alto/)).not.toHaveAttribute('aria-pressed')
    expect(screen.getByRole('button', { name: 'Desenhar' })).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')).toEqual([])
    // with no tool, a tap opens the zone's sheet as before
    fireEvent.click(blob(/^Z1 Clareira/))
    expect(await screen.findByRole('region', { name: 'Clareira' })).toBeInTheDocument()
  })

  it('saves a watering with litres and a note, closes the water task only, and can undo it', async () => {
    const water = task({ due_on: addDays(fieldToday(), -2) })
    const weeds = task({ id: '40000000-0000-4000-8000-000000000002', title: 'Arrancar ervas', kind: 'other' })
    const { calls } = paintApi([testZone, alto], [water, weeds])
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    fireEvent.click(blob(/^Z2 Alto/))
    const form = await screen.findByRole('form', { name: 'Guardar a rega' })
    expect(form).toHaveTextContent(/^Hoje, /)

    // M1's rule: only the water task is ticked by default
    const waterTick = within(form).getByRole('checkbox', { name: /Regar a clareira/ })
    expect(waterTick).toBeChecked()
    expect(waterTick.closest('label')).toHaveTextContent('Fechar também a tarefa Regar a clareira em Clareira, com 2 dias de atraso')
    expect(within(form).getByRole('checkbox', { name: /Arrancar ervas/ })).not.toBeChecked()

    await userEvent.click(within(form).getByRole('button', { name: 'Acrescentar litros' }))
    const clareiraLitres = within(form).getByRole('textbox', { name: 'Z1 Clareira, litros' })
    await waitFor(() => expect(clareiraLitres).toHaveFocus())
    await userEvent.type(clareiraLitres, '40')
    await userEvent.click(within(form).getByRole('button', { name: 'Acrescentar uma nota' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nota' }), 'Com a mangueira')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar rega' }))

    const toast = await screen.findByText(/^Rega guardada em Clareira e Alto\. Tarefa feita: Regar a clareira\./)
    // back to the map with no tool
    expect(screen.queryByRole('form', { name: 'Guardar a rega' })).not.toBeInTheDocument()
    expect(tool('Regar')).not.toHaveAttribute('aria-pressed')
    const entry = putsTo(calls, '/api/activities')
    expect(entry).toHaveLength(1)
    expect(entry[0]!.body).toEqual({
      type: 'watering',
      performed_on: fieldToday(),
      notes: 'Com a mangueira',
      zones: [
        { zone_id: testZone.id, quantity: 40, unit: 'litres' },
        { zone_id: alto.id, quantity: null, unit: null },
      ],
      species: [],
      base_version: null,
    })
    const entryId = entry[0]!.path.split('/').pop()
    await waitFor(() => expect(putsTo(calls, '/api/tasks')).toHaveLength(1))
    expect(putsTo(calls, '/api/tasks')[0]).toMatchObject({
      path: `/api/tasks/${water.id}`,
      body: { status: 'done', resolved_by_activity_id: entryId },
    })

    await userEvent.click(within(toast).getByRole('button', { name: 'Anular' }))
    expect(await screen.findByText('Rega anulada.')).toBeInTheDocument()
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === `/api/activities/${entryId}`)).toBe(true))
    expect(putsTo(calls, '/api/tasks')[1]).toMatchObject({ path: `/api/tasks/${water.id}`, body: { status: 'open', resolved_by_activity_id: null } })
  })

  it('undo reopens a task from its version now, keeping what changed since', async () => {
    const water = task({ due_on: addDays(fieldToday(), -2) })
    // once the close is through, the server's list has the task at a later version, renamed on another phone
    let closed = false
    const { calls } = paintApi([testZone, alto], [water], [], {
      'GET /api/tasks': () => ({
        status: 200,
        body: [closed ? { ...water, title: 'Regar bem a clareira', status: 'done', resolved_by_activity_id: 'x', version: 5 } : water],
      }),
      'PUT /api/tasks/[^/]+': ({ path, body }) => {
        closed = true
        return { status: 200, body: { ...water, ...(body as object), id: path.split('/').pop(), version: 2 } }
      },
    })
    const { queryClient } = renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    const form = await screen.findByRole('form', { name: 'Guardar a rega' })
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar rega' }))
    const toast = await screen.findByText(/^Rega guardada em Clareira\. Tarefa feita: Regar a clareira\./)
    // the list after the close has come back from the server
    await waitFor(() => expect(queryClient.getQueryData<Task[]>(['tasks'])?.[0]?.version).toBe(5))

    await userEvent.click(within(toast).getByRole('button', { name: 'Anular' }))
    await waitFor(() => expect(putsTo(calls, '/api/tasks')).toHaveLength(2))
    expect(putsTo(calls, '/api/tasks')[1]).toMatchObject({
      path: `/api/tasks/${water.id}`,
      body: { status: 'open', resolved_by_activity_id: null, title: 'Regar bem a clareira', base_version: 5 },
    })
  })

  it('refits the plot in the whole map once a painting ends', async () => {
    paintApi()
    // no zoom animation: it would end after the test, on a map already gone
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const resize = vi.spyOn(LeafletMap.prototype, 'invalidateSize')
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    fit.mockClear()
    resize.mockClear()

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar e voltar ao mapa sem guardar' }))
    await waitFor(() => expect(fit).toHaveBeenCalled())
    expect(resize).toHaveBeenCalled()
    const bounds = fit.mock.calls.at(-1)![0] as LatLngBounds
    expect([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]).toEqual([0, 0, 400, 400])
  })

  it('logs another day, never a future one', async () => {
    const { calls } = paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    const form = await screen.findByRole('form', { name: 'Guardar a rega' })
    await userEvent.click(within(form).getByRole('button', { name: 'Mudar o dia' }))
    const day = within(form).getByLabelText('Dia da rega')
    expect(day).toHaveAttribute('max', fieldToday())
    fireEvent.change(day, { target: { value: addDays(fieldToday(), 1) } })
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar rega' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('A rega não pode ser depois de hoje.')
    expect(putsTo(calls, '/api/activities')).toEqual([])

    const yesterday = addDays(fieldToday(), -1)
    fireEvent.change(day, { target: { value: yesterday } })
    expect(form).toHaveTextContent(/^Ontem, /)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar rega' }))
    expect(await screen.findByText(/^Rega guardada em Clareira, ontem\./)).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')[0]!.body).toMatchObject({ performed_on: yesterday })
  })

  it('offline: the watering is kept on the phone and counts as saved', async () => {
    const { calls } = paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    onlineManager.setOnline(false)
    onTestFinished(() => onlineManager.setOnline(true))
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    await userEvent.click(await screen.findByRole('button', { name: 'Guardar rega' }))
    expect(await screen.findByText(/^Rega guardada em Clareira\. Vai ser enviada quando houver rede\./)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Guardar a rega' })).not.toBeInTheDocument()
    // the map shows it watered at once
    expect(await screen.findByRole('button', { name: 'Z1 Clareira, regada' })).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(putsTo(calls, '/api/activities')).toHaveLength(1))
  })

  it('a small zone inside a painted big one still wins the tap there', async () => {
    const square = (x: number, y: number, w: number): Polygon => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] })
    const big: Zone = { ...testZone, geom: square(40, 40, 260) }
    const small: Zone = { ...alto, label: 'Ninho', geom: square(100, 100, 60) }
    paintApi([big, small])
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    // the painted big zone stays under the small one
    const paths = [...document.querySelectorAll('path.map-zone')]
    expect(paths.map((p) => p.classList.contains(`map-zone--${small.id}`))).toEqual([false, true])
    await userEvent.click(document.querySelector(`path.map-zone--${small.id}`)!)
    expect(await screen.findByText('A regar 2 zonas')).toBeInTheDocument()
    expect(blob(/^Z2 Ninho/)).toHaveAttribute('aria-pressed', 'true')
  })

  it('picks zones from a list, without the photo', async () => {
    paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    await userEvent.click(screen.getByRole('button', { name: 'Escolher da lista' }))
    const list = screen.getByRole('group', { name: 'Plot 1' })
    await userEvent.click(within(list).getByRole('checkbox', { name: 'Z2 Alto' }))
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    expect(blob(/^Z2 Alto/)).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(list).getByRole('checkbox', { name: 'Z2 Alto' }))
    expect(screen.getByText('Toca nas zonas que regaste')).toBeInTheDocument()
  })

  it('the zone sheet’s Registar paints that zone with no tool yet; picking Regar keeps it', async () => {
    paintApi()
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Z1 Clareira, por regar' }))
    const sheet = await screen.findByRole('region', { name: 'Clareira' })
    await userEvent.click(within(sheet).getByRole('button', { name: 'Registar' }))
    expect(screen.queryByRole('region', { name: 'Clareira' })).not.toBeInTheDocument()
    expect(screen.getByText('1 zona escolhida')).toBeInTheDocument()
    expect(screen.getByText('Escolhe em baixo o que fizeste')).toBeInTheDocument()
    expect(tool('Regar')).toHaveAttribute('aria-pressed', 'false')
    expect(blob(/^Z1 Clareira/)).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(tool('Regar'))
    expect(screen.getByText('A regar 1 zona')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar rega' })).toBeInTheDocument()
  })

  it('opens from a link with the tool and zones (the zone page’s Regar)', async () => {
    paintApi()
    const { router } = renderApp(`/?tool=watering&paint=${alto.id}`)
    expect(await screen.findByText('A regar 1 zona')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.search).toBe(''))
    await waitFor(() => expect(blob(/^Z2 Alto/)).toHaveAttribute('aria-pressed', 'true'))
  })

  it('an old /log?zone= link opens the water tool with those zones painted', async () => {
    paintApi()
    const { router } = renderApp(`/log?zone=${testZone.id}&zone=${alto.id}`)
    expect(await screen.findByText('A regar 2 zonas')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    await waitFor(() => expect(router.state.location.search).toBe(''))
    await waitFor(() => expect(blob(/^Z1 Clareira/)).toHaveAttribute('aria-pressed', 'true'))
    expect(blob(/^Z2 Alto/)).toHaveAttribute('aria-pressed', 'true')
    expect(tool('Regar')).toHaveAttribute('aria-pressed', 'true')
  })

  it('a plain /log opens the water tool with nothing painted yet', async () => {
    paintApi()
    const { router } = renderApp('/log')
    expect(await screen.findByText('Toca nas zonas que regaste')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(tool('Regar')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('link', { name: 'Registar' })).not.toBeInTheDocument()
  })
})

const sobreiro: Species = { id: '50000000-0000-4000-8000-000000000001', scientific_name: 'Quercus suber', common_name: 'sobreiro', notes: null, created_at: 'x', updated_at: 'x' }
const castanheiro: Species = { id: '50000000-0000-4000-8000-000000000002', scientific_name: 'Castanea sativa', common_name: 'castanheiro', notes: null, created_at: 'x', updated_at: 'x' }

async function paintBoth(toolName: string) {
  await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
  await userEvent.click(tool(toolName))
  fireEvent.click(blob(/^Z1 Clareira/))
  fireEvent.click(blob(/^Z2 Alto/))
}

describe('painting with Plantar, Semear and Outro', () => {
  it('plants: continue to the second step, trees per zone, species with counts, a warning for trees left', async () => {
    const plant = task({ title: 'Plantar a clareira', kind: 'plant' })
    const { calls } = paintApi([testZone, alto], [plant], [sobreiro, castanheiro])
    renderApp('/')
    await paintBoth('Plantar')
    expect(await screen.findByText('A plantar 2 zonas')).toBeInTheDocument()
    // painted green
    expect(document.querySelector(`path.map-zone--${testZone.id}`)!.getAttribute('fill')).toBe('#3E8E3A')
    await userEvent.click(screen.getByRole('button', { name: 'Continuar com 2 zonas' }))

    const form = await screen.findByRole('form', { name: 'Plantar em 2 zonas' })
    await waitFor(() => expect(within(form).getByRole('heading', { name: 'Plantar em 2 zonas' })).toHaveFocus())
    // the tools and the banner make room
    expect(screen.queryByRole('group', { name: 'Registar o que fizeste' })).not.toBeInTheDocument()
    expect(screen.queryByText('A plantar 2 zonas')).not.toBeInTheDocument()

    // stepper and typed number
    const plus = within(form).getByRole('button', { name: 'Mais uma árvore em Clareira' })
    const minus = within(form).getByRole('button', { name: 'Menos uma árvore em Clareira' })
    expect(minus).toBeDisabled()
    await userEvent.click(plus)
    await userEvent.click(plus)
    await userEvent.click(plus)
    await userEvent.click(minus)
    expect(within(form).getByRole('textbox', { name: 'Árvores em Clareira' })).toHaveValue('2')
    await userEvent.clear(within(form).getByRole('textbox', { name: 'Árvores em Clareira' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Árvores em Clareira' }), '32')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Árvores em Alto' }), '12')
    expect(form).toHaveTextContent('44 árvores ainda sem espécie')

    // the first species takes the trees left; the count can be changed
    await userEvent.click(within(form).getByRole('button', { name: 'sobreiro' }))
    expect(within(form).getByRole('button', { name: 'sobreiro' })).toHaveAttribute('aria-pressed', 'true')
    const sob = within(form).getByRole('textbox', { name: 'Quantas árvores de sobreiro?' })
    expect(sob).toHaveValue('44')
    expect(form).toHaveTextContent('Todas as 44 árvores têm espécie')
    await userEvent.clear(sob)
    await userEvent.type(sob, '28')
    expect(form).toHaveTextContent('16 árvores ainda sem espécie')
    await userEvent.click(within(form).getByRole('button', { name: 'castanheiro' }))
    expect(within(form).getByRole('textbox', { name: 'Quantas árvores de castanheiro?' })).toHaveValue('16')
    await userEvent.clear(within(form).getByRole('textbox', { name: 'Quantas árvores de castanheiro?' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Quantas árvores de castanheiro?' }), '12')
    expect(form).toHaveTextContent('4 árvores ainda sem espécie')

    // back to the painting: the zones and what was typed are kept
    await userEvent.click(within(form).getByRole('button', { name: 'Voltar às zonas pintadas' }))
    expect(screen.getByText('A plantar 2 zonas')).toBeInTheDocument()
    expect(blob(/^Z2 Alto/)).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continuar com 2 zonas' })).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: 'Continuar com 2 zonas' }))
    expect(within(form).getByRole('textbox', { name: 'Árvores em Clareira' })).toHaveValue('32')

    // the plant task is ticked; saving is allowed with trees left without species
    expect(within(form).getByRole('checkbox', { name: /Plantar a clareira/ })).toBeChecked()
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar plantação' }))
    const toast = await screen.findByText(/^Plantação guardada em Clareira e Alto\. Tarefa feita: Plantar a clareira\./)
    expect(screen.queryByRole('form', { name: 'Plantar em 2 zonas' })).not.toBeInTheDocument()
    expect(tool('Plantar')).not.toHaveAttribute('aria-pressed')
    const entry = putsTo(calls, '/api/activities')
    expect(entry[0]!.body).toEqual({
      type: 'planting',
      performed_on: fieldToday(),
      notes: null,
      zones: [
        { zone_id: testZone.id, quantity: 32, unit: 'trees' },
        { zone_id: alto.id, quantity: 12, unit: 'trees' },
      ],
      species: [
        { species_id: sobreiro.id, quantity: 28, unit: 'trees', notes: null },
        { species_id: castanheiro.id, quantity: 12, unit: 'trees', notes: null },
      ],
      base_version: null,
    })
    await userEvent.click(within(toast).getByRole('button', { name: 'Anular' }))
    expect(await screen.findByText('Plantação anulada.')).toBeInTheDocument()
  })

  it('plants with no counts at all, on another day with a note', async () => {
    const { calls } = paintApi([testZone, alto], [], [sobreiro])
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Plantar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar com 1 zona' }))
    const form = await screen.findByRole('form', { name: 'Plantar em Clareira' })
    await userEvent.click(within(form).getByRole('button', { name: 'sobreiro' }))
    expect(within(form).getByRole('textbox', { name: 'Quantas árvores de sobreiro?' })).toHaveValue('')
    await userEvent.click(within(form).getByRole('button', { name: 'Mudar o dia' }))
    const yesterday = addDays(fieldToday(), -1)
    fireEvent.change(within(form).getByLabelText('Dia da plantação'), { target: { value: yesterday } })
    await userEvent.click(within(form).getByRole('button', { name: 'Acrescentar uma nota' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Nota' }), 'Com tubos')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar plantação' }))
    expect(await screen.findByText(/^Plantação guardada em Clareira, ontem\./)).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')[0]!.body).toEqual({
      type: 'planting',
      performed_on: yesterday,
      notes: 'Com tubos',
      zones: [{ zone_id: testZone.id, quantity: null, unit: null }],
      species: [{ species_id: sobreiro.id, quantity: null, unit: null, notes: null }],
      base_version: null,
    })
  })

  it('sows: covas by default or sementes, the seed mix with optional counts and no sum check', async () => {
    const { calls } = paintApi([testZone, alto], [], [sobreiro, castanheiro])
    renderApp('/')
    await paintBoth('Semear')
    expect(await screen.findByText('A semear 2 zonas')).toBeInTheDocument()
    expect(document.querySelector(`path.map-zone--${testZone.id}`)!.getAttribute('fill')).toBe('#F2D14A')
    await userEvent.click(screen.getByRole('button', { name: 'Continuar com 2 zonas' }))
    const form = await screen.findByRole('form', { name: 'Semear em 2 zonas' })
    expect(within(form).getByRole('radio', { name: 'covas' })).toBeChecked()
    expect(within(form).getByRole('group', { name: 'Quantas covas?' })).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Mais uma cova em Clareira' }))
    expect(within(form).getByRole('textbox', { name: 'Covas em Clareira' })).toHaveValue('1')
    await userEvent.click(within(form).getByRole('radio', { name: 'sementes' }))
    expect(within(form).getByRole('group', { name: 'Quantas sementes?' })).toBeInTheDocument()
    await userEvent.clear(within(form).getByRole('textbox', { name: 'Sementes em Clareira' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Sementes em Clareira' }), '300')
    await userEvent.click(within(form).getByRole('button', { name: 'sobreiro' }))
    await userEvent.click(within(form).getByRole('button', { name: 'castanheiro' }))
    expect(within(form).getByRole('textbox', { name: 'Quantas sementes de sobreiro?' })).toHaveValue('')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Quantas sementes de sobreiro?' }), '50')
    expect(form).not.toHaveTextContent(/sem espécie/)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar sementeira' }))
    expect(await screen.findByText(/^Sementeira guardada em Clareira e Alto\./)).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')[0]!.body).toEqual({
      type: 'sowing',
      performed_on: fieldToday(),
      notes: null,
      zones: [
        { zone_id: testZone.id, quantity: 300, unit: 'seeds' },
        { zone_id: alto.id, quantity: null, unit: null },
      ],
      species: [
        { species_id: sobreiro.id, quantity: 50, unit: 'seeds', notes: null },
        { species_id: castanheiro.id, quantity: null, unit: null, notes: null },
      ],
      base_version: null,
    })
  })

  it('sows in covas, and refuses a count that is not a whole number', async () => {
    const { calls } = paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Semear'))
    fireEvent.click(blob(/^Z1 Clareira/))
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar com 1 zona' }))
    const form = await screen.findByRole('form', { name: 'Semear em Clareira' })
    expect(form).toHaveTextContent('Ainda não há espécies.')
    await userEvent.type(within(form).getByRole('textbox', { name: 'Covas em Clareira' }), '2,5')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar sementeira' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('As covas são números inteiros a partir de 1, como 30.')
    expect(putsTo(calls, '/api/activities')).toEqual([])
    await userEvent.clear(within(form).getByRole('textbox', { name: 'Covas em Clareira' }))
    await userEvent.type(within(form).getByRole('textbox', { name: 'Covas em Clareira' }), '120')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar sementeira' }))
    await screen.findByText(/^Sementeira guardada em Clareira\./)
    expect(putsTo(calls, '/api/activities')[0]!.body).toMatchObject({
      type: 'sowing',
      zones: [{ zone_id: testZone.id, quantity: 120, unit: 'holes' }],
      species: [],
    })
  })

  it('Outro, Adubar: optional kg per zone, closes the fertilise task', async () => {
    const feed = task({ title: 'Adubar a clareira', kind: 'fertilize' })
    const water = task({ id: '40000000-0000-4000-8000-000000000003', title: 'Regar a clareira', kind: 'water' })
    const { calls } = paintApi([testZone, alto], [feed, water])
    renderApp('/')
    await paintBoth('Outro')
    expect(await screen.findByText('Outro trabalho em 2 zonas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Adubar' }))
    expect(screen.getByRole('button', { name: 'Adubar' })).toHaveAttribute('aria-pressed', 'true')
    const form = screen.getByRole('form', { name: 'Guardar a adubação' })
    expect(within(form).getByRole('checkbox', { name: /Adubar a clareira/ })).toBeChecked()
    expect(within(form).getByRole('checkbox', { name: /Regar a clareira/ })).not.toBeChecked()
    await userEvent.click(within(form).getByRole('button', { name: 'Acrescentar kg' }))
    // focus moves to the first field on the next frame: wait for it, or the typing for Alto can land on Clareira
    await waitFor(() => expect(within(form).getByRole('textbox', { name: 'Z1 Clareira, kg' })).toHaveFocus())
    await userEvent.type(within(form).getByRole('textbox', { name: 'Z2 Alto, kg' }), '5')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar adubação' }))
    const toast = await screen.findByText(/^Adubação guardada em Clareira e Alto\. Tarefa feita: Adubar a clareira\./)
    // the zones go in the order they were painted
    expect(putsTo(calls, '/api/activities')[0]!.body).toEqual({
      type: 'fertilizing',
      performed_on: fieldToday(),
      notes: null,
      zones: [
        { zone_id: testZone.id, quantity: null, unit: null },
        { zone_id: alto.id, quantity: 5, unit: 'kg' },
      ],
      species: [],
      base_version: null,
    })
    await userEvent.click(within(toast).getByRole('button', { name: 'Anular' }))
    expect(await screen.findByText('Adubação anulada.')).toBeInTheDocument()
  })

  it('Outro, Outra atividade: the note says what was done and is needed', async () => {
    const { calls } = paintApi()
    renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Outro'))
    fireEvent.click(blob(/^Z1 Clareira/))
    await userEvent.click(await screen.findByRole('button', { name: 'Outra atividade' }))
    const form = screen.getByRole('form', { name: 'Guardar a atividade' })
    expect(within(form).queryByRole('button', { name: /Acrescentar kg|Acrescentar litros/ })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar atividade' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Escreve na nota o que fizeste.')
    const note = within(form).getByRole('textbox', { name: 'Nota: o que fizeste?' })
    expect(note).toHaveFocus()
    expect(putsTo(calls, '/api/activities')).toEqual([])
    await userEvent.type(note, 'Cortei as silvas')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar atividade' }))
    expect(await screen.findByText(/^Atividade guardada em Clareira\./)).toBeInTheDocument()
    expect(putsTo(calls, '/api/activities')[0]!.body).toEqual({
      type: 'other',
      performed_on: fieldToday(),
      notes: 'Cortei as silvas',
      zones: [{ zone_id: testZone.id, quantity: null, unit: null }],
      species: [],
      base_version: null,
    })
  })

  it('switching tools keeps the painted zones', async () => {
    paintApi()
    renderApp('/')
    await paintBoth('Regar')
    expect(await screen.findByText('A regar 2 zonas')).toBeInTheDocument()
    await userEvent.click(tool('Semear'))
    expect(screen.getByText('A semear 2 zonas')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continuar com 2 zonas' })).toBeInTheDocument()
    await userEvent.click(tool('Outro'))
    expect(screen.getByText('Outro trabalho em 2 zonas')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'O que fizeste?' })).toBeInTheDocument()
  })
})
