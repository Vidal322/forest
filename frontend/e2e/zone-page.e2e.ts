import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { ensureField, putPlot, putZone, rect, shot } from './helpers.ts'

const lisbon = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(d)
const daysAgo = (n: number) => lisbon(new Date(Date.now() - n * 86_400_000))

async function put(request: APIRequestContext, path: string, data: unknown) {
  const res = await request.put(path, { data })
  expect(res.ok(), await res.text()).toBeTruthy()
}

test('the zone page: its photo, state, tasks, trees as symbols and history in sentences', async ({ page, request }) => {
  await ensureField(request)
  const stamp = Date.now()
  const plotId = await putPlot(request, `Parcela ${stamp}`, rect(100, 100, 700, 500))
  const zone = await putZone(request, plotId, 'Faixa oeste', rect(200, 200, 160, 220))
  const other = await putZone(request, plotId, 'Encosta norte', rect(420, 200, 200, 160))

  const sobreiro = randomUUID()
  const castanheiro = randomUUID()
  await put(request, `/api/species/${sobreiro}`, { scientific_name: `Quercus suber ${stamp}`, common_name: 'sobreiro', notes: null })
  await put(request, `/api/species/${castanheiro}`, { scientific_name: `Castanea sativa ${stamp}`, common_name: 'castanheiro', notes: null })

  // a planting long ago, then waterings with the other zone; nothing for 20 days: it needs water
  await put(request, `/api/activities/${randomUUID()}`, {
    type: 'planting',
    performed_on: daysAgo(45),
    notes: null,
    zones: [{ zone_id: zone, quantity: 30, unit: 'trees' }],
    // listed castanheiro first: the sentence still follows the legend (sobreiro was added first)
    species: [
      { species_id: castanheiro, quantity: 10, unit: 'trees', notes: null },
      { species_id: sobreiro, quantity: 20, unit: 'trees', notes: null },
    ],
  })
  for (const [i, ago] of [40, 35, 30, 25, 20].entries()) {
    await put(request, `/api/activities/${randomUUID()}`, {
      type: 'watering',
      performed_on: daysAgo(ago),
      notes: i === 4 ? 'Com a cisterna' : null,
      zones: [
        { zone_id: zone, quantity: i === 4 ? 40 : null, unit: i === 4 ? 'litres' : null },
        { zone_id: other, quantity: null, unit: null },
      ],
      species: [],
    })
  }
  await put(request, `/api/zones/${zone}/trees/${sobreiro}`, { alive: 19, dead: 1 })
  await put(request, `/api/zones/${zone}/trees/${castanheiro}`, { alive: 10, dead: 0 })
  await put(request, `/api/tasks/${randomUUID()}`, {
    plot_id: null,
    zone_id: zone,
    title: 'Falta adubar e regar',
    description: null,
    kind: 'other',
    status: 'open',
    due_on: daysAgo(8),
    resolved_by_activity_id: null,
  })

  await page.goto(`/zones/${zone}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Faixa oeste' })).toBeVisible()
  // place names in Alegreya italic
  expect(await page.getByRole('heading', { level: 1 }).evaluate((h) => getComputedStyle(h).fontStyle)).toBe('italic')
  await expect(page.getByRole('img', { name: 'Fotografia da zona Faixa oeste, marcada como por regar' })).toBeVisible()
  await expect(page.locator('.zone-page__status')).toContainText(/^Sem rega há 20 dias\. Nesta altura do ano, rega-se de \d+ em \d+ dias\./)
  await expect(page.getByRole('heading', { name: '29 de 30 árvores vivas' })).toBeVisible()
  await expect(page.locator('.tree-symbols svg')).toHaveCount(30)
  await expect(page.getByRole('list', { name: 'Legenda das árvores' }).getByRole('listitem')).toHaveText(['sobreiro, 19', 'castanheiro, 10', '1 morta'])
  await expect(page.getByRole('button', { name: 'Feita: Falta adubar e regar' })).toBeVisible()

  // history: the newest five, in sentences; the other zone's name as a place
  const entries = page.locator('.history__item')
  await expect(entries).toHaveCount(5)
  await expect(entries.first()).toContainText('Regada com Encosta norte, 40 litros')
  await expect(entries.first()).toContainText('Com a cisterna')
  await shot(page, 'zone-page')
  await page.getByRole('button', { name: 'Ver tudo (6)' }).click()
  await expect(entries).toHaveCount(6)
  // the species in the tree legend's order, whatever order the planting listed them in
  await expect(entries.last()).toContainText('30 árvores plantadas: sobreiro (20) e castanheiro (10)')
  // only <main> scrolls: a tall window shows the whole page in one picture
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 1900 })
  await shot(page, 'zone-page-all')
  await page.setViewportSize(size)

  // an entry still opens to edit or delete
  await entries.last().click()
  await expect(page.getByRole('button', { name: 'Apagar' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar' }).click()

  // "Corrigir" edits the counts
  await page.getByRole('button', { name: 'Corrigir' }).click()
  await page.getByRole('button', { name: 'castanheiro, mais uma morta' }).click()
  await page.getByRole('form', { name: 'Contar árvores' }).getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('heading', { name: '29 de 31 árvores vivas' })).toBeVisible()
  await expect(page.locator('.tree-symbols svg')).toHaveCount(31)

  // Regar opens the map's water tool with this zone painted
  await page.getByRole('link', { name: 'Regar' }).click()
  await expect(page.getByText('A regar 1 zona')).toBeVisible()
  await shot(page, 'zone-page-regar')
})

test('over 100 trees, one symbol stands for 10', async ({ page, request }) => {
  await ensureField(request)
  const plotId = await putPlot(request, `Parcela grande ${Date.now()}`, rect(100, 100, 700, 500))
  const zone = await putZone(request, plotId, 'Pinhal', rect(200, 200, 300, 200))
  const pinheiro = randomUUID()
  await put(request, `/api/species/${pinheiro}`, { scientific_name: `Pinus pinea ${Date.now()}`, common_name: 'pinheiro-manso', notes: null })
  await put(request, `/api/zones/${zone}/trees/${pinheiro}`, { alive: 240, dead: 30 })

  await page.goto(`/zones/${zone}`)
  await expect(page.getByRole('heading', { name: '240 de 270 árvores vivas' })).toBeVisible()
  await expect(page.locator('.tree-symbols svg')).toHaveCount(24 + 3)
  await expect(page.getByRole('list', { name: 'Legenda das árvores' })).toContainText('Cada símbolo são 10 árvores')
  await expect(page.locator('.zone-page__status')).toContainText('Sem nada.')
  await shot(page, 'zone-page-many-trees')
})
