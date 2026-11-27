import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser } from 'leaflet'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Polygon, Zone } from '../api/plots'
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

function paintApi(zones: Zone[] = [testZone, alto], tasks: Task[] = []) {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  return fakeApi({
    'GET /api/field': () => ({ status: 200, body: testField }),
    'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
    'GET /api/zones': () => ({ status: 200, body: zones }),
    'GET /api/tasks': () => ({ status: 200, body: tasks }),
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

  it('the other tools open the log page with the painted zones, until they paint too', async () => {
    paintApi()
    const { router } = renderApp('/')
    await screen.findByRole('button', { name: 'Z1 Clareira, por regar' })
    await userEvent.click(tool('Regar'))
    fireEvent.click(blob(/^Z1 Clareira/))
    await screen.findByText('A regar 1 zona')
    await userEvent.click(tool('Plantar'))
    expect(router.state.location.pathname).toBe('/log')
    expect(router.state.location.search).toBe(`?type=planting&zone=${testZone.id}`)
    expect(await screen.findByRole('button', { name: 'Plantação' })).toHaveAttribute('aria-pressed', 'true')
  })
})
