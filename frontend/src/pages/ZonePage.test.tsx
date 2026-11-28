import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Activity } from '../api/activities'
import type { Task } from '../api/tasks'
import { addDays, daysBetween, fieldToday, formatDay } from '../domain/dates'
import { fakeApi } from '../test/fakeApi'
import { testPlot, testZone } from '../test/fixtures'
import { renderApp } from '../test/render'

const today = fieldToday()
const sowing: Activity = {
  id: '50000000-0000-4000-8000-000000000001',
  type: 'sowing',
  performed_on: addDays(today, -3),
  notes: 'Ninhos feitos',
  zones: [
    { zone_id: testZone.id, quantity: 100, unit: 'holes' },
    { zone_id: '20000000-0000-4000-8000-0000000000ff', quantity: 80, unit: 'holes' },
  ],
  species: [{ species_id: 's1', quantity: null, unit: null, notes: null }],
  version: 2,
  created_at: 'x',
  updated_at: 'x',
}

function zoneApi(taskList: Task[] = []) {
  let entries = [sowing]
  let trees: { zone_id: string; species_id: string; alive: number; dead: number }[] = []
  return fakeApi({
    'DELETE /api/activities/[^/]+': ({ path }) => {
      entries = entries.filter((a) => a.id !== path.split('/').pop())
      return { status: 204 }
    },
    'GET /api/zones': () => ({ status: 200, body: [testZone] }),
    'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
    'GET /api/activities.*': () => ({ status: 200, body: entries }),
    'GET /api/tasks': () => ({ status: 200, body: taskList }),
    'GET /api/species': () => ({ status: 200, body: [{ id: 's1', scientific_name: 'Quercus suber', common_name: 'sobreiro', notes: null, updated_at: 'x' }] }),
    'GET /api/tree-counts': () => ({ status: 200, body: trees }),
    'PUT /api/zones/[^/]+/trees/[^/]+': ({ path, body }) => {
      const [, , , zone_id, , species_id] = path.split('/')
      const c = { zone_id: zone_id!, species_id: species_id!, ...(body as { alive: number; dead: number }) }
      trees = [...trees.filter((t) => t.species_id !== species_id), c]
      return { status: 200, body: c }
    },
    'PUT /api/activities/[^/]+': ({ body }) => ({ status: 200, body: { ...sowing, ...(body as object), version: 3 } }),
    'PUT /api/tasks/[^/]+': ({ path, body }) => ({ status: 201, body: { ...(body as object), id: path.split('/').pop(), version: 1, completed_at: null, created_at: 'x', updated_at: 'x' } }),
  })
}

describe('ZonePage', () => {
  it('shows the zone’s history with quantities, species and notes', async () => {
    zoneApi()
    renderApp(`/zones/${testZone.id}`)
    expect(await screen.findByRole('heading', { name: 'Clareira' })).toBeInTheDocument()
    expect(screen.getByText('Zona Z1 da parcela Plot 1, 0,23 ha')).toBeInTheDocument()
    const history = await screen.findByRole('button', { name: /Editar: .*Sementeira/ })
    // the other zone of that sowing was deleted since
    expect(history).toHaveTextContent(`Editar: Sementeira, ${formatDay(sowing.performed_on, today)}: 100 covas semeadas com uma zona apagada: sobreiroNinhos feitos`)
  })

  it('says the zone’s state in a sentence, on its photo crop', async () => {
    zoneApi()
    renderApp(`/zones/${testZone.id}`)
    await screen.findByRole('heading', { name: 'Clareira' })
    const days = daysBetween(testZone.last_sown_on!, today)
    expect(screen.getByText(`Sem rega há ${days} dias.`).parentElement).toHaveTextContent(
      `Sem rega há ${days} dias. Nesta altura do ano, rega-se de 7 em 7 dias.`,
    )
    expect(screen.getByRole('img', { name: 'Fotografia da zona Clareira, marcada como por regar' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voltar ao mapa' })).toHaveAttribute('href', `/?zone=${testZone.id}`)
    expect(screen.getByRole('link', { name: 'Editar contorno' })).toHaveAttribute('href', `/?edit=${testZone.id}`)
    // reached from the map: its tab stays lit
    const tabs = screen.getAllByRole('navigation', { name: 'Principal' }).at(-1)!
    expect(within(tabs).getByRole('link', { name: 'Mapa' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Mais' })).not.toHaveAttribute('aria-current')
  })

  it('names the other zones of an entry, and shows the first entries until "Ver tudo"', async () => {
    const other = { ...testZone, id: '20000000-0000-4000-8000-000000000002', code: 'Z2', label: 'Encosta norte' }
    const waterings: Activity[] = Array.from({ length: 7 }, (_, i) => ({
      ...sowing,
      id: `50000000-0000-4000-8000-00000000010${i}`,
      type: 'watering',
      performed_on: addDays(today, -i),
      notes: null,
      species: [],
      zones: [
        { zone_id: testZone.id, quantity: i === 0 ? 40 : null, unit: i === 0 ? 'litres' : null },
        { zone_id: other.id, quantity: null, unit: null },
      ],
    }))
    fakeApi({
      'GET /api/zones': () => ({ status: 200, body: [testZone, other] }),
      'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
      'GET /api/activities.*': () => ({ status: 200, body: waterings }),
      'GET /api/tasks': () => ({ status: 200, body: [] }),
      'GET /api/species': () => ({ status: 200, body: [] }),
      'GET /api/tree-counts': () => ({ status: 200, body: [] }),
    })
    renderApp(`/zones/${testZone.id}`)
    const entries = await screen.findAllByRole('button', { name: /^Editar: Rega/ })
    expect(entries).toHaveLength(5)
    expect(entries[0]).toHaveTextContent('Regada com Encosta norte, 40 litros')
    expect(within(entries[1]!).getByText('Encosta norte')).toHaveClass('place')
    await userEvent.click(screen.getByRole('button', { name: 'Ver tudo (7)' }))
    expect(screen.getAllByRole('button', { name: /^Editar: Rega/ })).toHaveLength(7)
    expect(screen.queryByRole('button', { name: /Ver tudo/ })).not.toBeInTheDocument()
  })

  it('edits an entry from its version', async () => {
    const api = zoneApi()
    renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: /Editar: .*Sementeira/ }))
    expect(screen.getByText(/1 zona apagada fica de fora/)).toBeInTheDocument()
    const qty = screen.getByRole('textbox', { name: /Clareira, covas/ })
    await userEvent.clear(qty)
    await userEvent.type(qty, '120')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Registo guardado.')).toBeInTheDocument()
    const body = api.calls.find((c) => c.method === 'PUT')!.body as Record<string, unknown>
    expect(body.base_version).toBe(2)
    // the entry's other zone was deleted meanwhile: left out (the server would refuse it)
    expect(body.zones).toEqual([{ zone_id: testZone.id, quantity: 120, unit: 'holes' }])
    expect(body.species).toEqual([{ species_id: 's1', quantity: null, unit: null, notes: null }])
  })

  it('adds a task to this zone', async () => {
    const api = zoneApi()
    renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: /Acrescentar tarefa/ }))
    expect(screen.queryByLabelText('Onde')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('O que há para fazer?'), 'Regar')
    await userEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Acrescentar tarefa' }))
    expect(await screen.findByText('Tarefa acrescentada: “Regar”.')).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ zone_id: testZone.id, plot_id: null, title: 'Regar' })
  })

  it('opens the map’s water tool with this zone painted, or the tools with it', async () => {
    zoneApi()
    renderApp(`/zones/${testZone.id}`)
    expect(await screen.findByRole('link', { name: 'Regar' })).toHaveAttribute('href', `/?tool=watering&paint=${testZone.id}`)
    expect(screen.getByRole('link', { name: 'Outra coisa' })).toHaveAttribute('href', `/?paint=${testZone.id}`)
  })

  it('draws one symbol per tree by species, or one per 10 over 100 trees (and says so)', async () => {
    const species = [
      { id: 's2', scientific_name: 'Castanea sativa', common_name: 'castanheiro', notes: null, created_at: '2026-02-01T00:00:00Z', updated_at: 'x' },
      { id: 's1', scientific_name: 'Quercus suber', common_name: 'sobreiro', notes: null, created_at: '2026-01-01T00:00:00Z', updated_at: 'x' },
    ]
    let trees = [
      { zone_id: testZone.id, species_id: 's2', alive: 10, dead: 0 },
      { zone_id: testZone.id, species_id: 's1', alive: 19, dead: 1 },
    ]
    fakeApi({
      'GET /api/zones': () => ({ status: 200, body: [testZone] }),
      'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
      'GET /api/activities.*': () => ({ status: 200, body: [] }),
      'GET /api/tasks': () => ({ status: 200, body: [] }),
      'GET /api/species': () => ({ status: 200, body: species }),
      'GET /api/tree-counts': () => ({ status: 200, body: trees }),
    })
    const { container, queryClient } = renderApp(`/zones/${testZone.id}`)
    expect(await screen.findByRole('heading', { name: '29 de 30 árvores vivas' })).toBeInTheDocument()
    // the oldest species first (sobreiro), each tree a symbol, the dead one crossed out
    expect(screen.getByText('sobreiro: 19 vivas, 1 morta; castanheiro: 10 vivas.')).toBeInTheDocument()
    expect(container.querySelectorAll('.tree-symbols svg')).toHaveLength(30)
    expect(within(screen.getByRole('list', { name: 'Legenda das árvores' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'sobreiro, 19',
      'castanheiro, 10',
      '1 morta',
    ])

    trees = [{ zone_id: testZone.id, species_id: 's1', alive: 145, dead: 20 }]
    await queryClient.invalidateQueries({ queryKey: ['tree-counts'] })
    expect(await screen.findByRole('heading', { name: '145 de 165 árvores vivas' })).toBeInTheDocument()
    expect(container.querySelectorAll('.tree-symbols svg')).toHaveLength(15 + 2)
    expect(screen.getByRole('list', { name: 'Legenda das árvores' })).toHaveTextContent('Cada símbolo são 10 árvores')
  })

  it('a path: says it needs no water, no Regar, no trees', async () => {
    const path = { ...testZone, kind: 'path' as const, label: 'Carreiro', needs_water: null }
    fakeApi({
      'GET /api/zones': () => ({ status: 200, body: [path] }),
      'GET /api/plots': () => ({ status: 200, body: [testPlot] }),
      'GET /api/activities.*': () => ({ status: 200, body: [] }),
      'GET /api/tasks': () => ({ status: 200, body: [] }),
      'GET /api/species': () => ({ status: 200, body: [] }),
      'GET /api/tree-counts': () => ({ status: 200, body: [] }),
    })
    renderApp(`/zones/${path.id}`)
    expect(await screen.findByText('É um caminho.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Regar' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Outra coisa' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /árvore/i })).not.toBeInTheDocument()
  })

  it('says so when the zone is gone', async () => {
    zoneApi()
    renderApp('/zones/20000000-0000-4000-8000-000000000999')
    expect(await screen.findByRole('heading', { name: 'Zona não encontrada' })).toBeInTheDocument()
  })

  it('keeps the version the form opened with, even if the list refreshes meanwhile', async () => {
    const api = zoneApi()
    const { queryClient } = renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: /Editar: .*Sementeira/ }))
    // another phone changed it: the list now says version 5
    queryClient.setQueryData<Activity[]>(['activities'], (l) => l?.map((a) => ({ ...a, version: 5 })))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await screen.findByText('Registo guardado.')
    expect((api.calls.find((c) => c.method === 'PUT')!.body as { base_version: number }).base_version).toBe(2)
  })

  it('closes and confirms when an entry is deleted', async () => {
    zoneApi()
    renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: /Editar: .*Sementeira/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Confirmar que apagas' })).getByRole('button', { name: 'Apagar' }))
    expect(await screen.findByText('Registo apagado.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar: .*Sementeira/ })).not.toBeInTheDocument()
  })

  it('counts trees by species, and records deaths', async () => {
    const api = zoneApi()
    renderApp(`/zones/${testZone.id}`)
    expect(await screen.findByText('Ainda não contaste árvores aqui.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Contar árvores' }))
    await userEvent.selectOptions(screen.getByLabelText('Acrescentar uma espécie'), 's1')
    await userEvent.click(screen.getByRole('button', { name: 'sobreiro, mais uma viva' }))
    await userEvent.click(screen.getByRole('button', { name: 'sobreiro, mais uma viva' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'Contar árvores' })).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('heading', { name: '2 de 2 árvores vivas' })).toBeInTheDocument()
    expect(screen.getByText('sobreiro: 2 vivas.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Corrigir' }))
    await userEvent.click(screen.getByRole('button', { name: 'sobreiro, menos uma viva' }))
    await userEvent.click(screen.getByRole('button', { name: 'sobreiro, mais uma morta' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'Contar árvores' })).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('heading', { name: '1 de 2 árvores vivas' })).toBeInTheDocument()
    expect(screen.getByText('sobreiro: 1 viva, 1 morta.')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Legenda das árvores' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'sobreiro, 1',
      '1 morta',
    ])
    const puts = api.calls.filter((c) => c.path.includes('/trees/'))
    expect(puts.map((c) => c.body)).toEqual([{ alive: 2, dead: 0 }, { alive: 1, dead: 1 }])
  })

  it('refuses tree counts the server would refuse', async () => {
    const api = zoneApi()
    renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Contar árvores' }))
    await userEvent.selectOptions(screen.getByLabelText('Acrescentar uma espécie'), 's1')
    const alive = screen.getByRole('textbox', { name: 'sobreiro, vivas' })
    await userEvent.clear(alive)
    await userEvent.type(alive, '20000')
    await userEvent.click(within(screen.getByRole('form', { name: 'Contar árvores' })).getByRole('button', { name: 'Guardar' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/^As quantidades são números inteiros de 0 a 10\s000\.$/)
    expect(api.calls.some((c) => c.path.includes('/trees/'))).toBe(false)
  })

  it('shows a task done by a log entry, with a link to that entry', async () => {
    const sown: Task = {
      id: '40000000-0000-4000-8000-000000000001',
      plot_id: null,
      zone_id: testZone.id,
      title: 'Falta semear',
      description: null,
      kind: 'sow',
      status: 'done',
      due_on: null,
      completed_at: new Date().toISOString(),
      resolved_by_activity_id: sowing.id,
      version: 2,
      created_at: 'x',
      updated_at: 'x',
    }
    zoneApi([sown])
    renderApp(`/zones/${testZone.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Mostrar feitas (1)' }))
    const link = await screen.findByRole('link', { name: /Feita com o registo: .*Sementeira/ })
    await userEvent.click(link)
    const entry = await screen.findByRole('button', { name: /Editar: .*Sementeira/ })
    await waitFor(() => expect(entry).toHaveFocus())
    expect(entry).toHaveClass('is-target')
  })
})
