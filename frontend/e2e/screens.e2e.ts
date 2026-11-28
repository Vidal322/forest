import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ensureField, putPlot, putZone, rect, shot } from './helpers.ts'

/**
 * The screens restyled in P6 (tasks, plot, stats, species, field setup, more, the draw menu), on a phone: place names
 * in Alegreya italic, numbers as lists or tables (no boxes in boxes), and a screenshot of each, whole.
 */

/** The font a place name is set in: "Alegreya italic". */
async function fontOf(el: Locator): Promise<string> {
  return el.evaluate((e) => {
    const s = getComputedStyle(e)
    return `${s.fontFamily.split(',')[0]!.replace(/['"]/g, '').trim()} ${s.fontStyle}`
  })
}

/** A screenshot of the whole page: only <main> scrolls, so the phone is made as tall as the page for it. */
async function shotWhole(page: Page, name: string) {
  const size = page.viewportSize()!
  const tall = await page.evaluate(() => {
    const main = document.querySelector('main')!
    return window.innerHeight - main.clientHeight + main.scrollHeight
  })
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(tall, 4000)) })
  await shot(page, name)
  await page.setViewportSize(size)
}

test('tasks, plot, stats, species, field, more and the draw menu in the new look', async ({ page, request }) => {
  test.setTimeout(90_000)
  await ensureField(request)
  const stamp = Date.now()
  const plotName = `Socalco ${stamp}`
  const plotId = await putPlot(request, plotName, rect(40, 560, 300, 200))
  const zone = await putZone(request, plotId, 'Ninhos', rect(60, 600, 100, 80))
  const zone2 = await putZone(request, plotId, 'Pomar velho', rect(200, 600, 100, 80))
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())
  const water = await request.put(`/api/activities/${randomUUID()}`, {
    data: {
      type: 'watering',
      performed_on: today,
      notes: null,
      zones: [
        { zone_id: zone, quantity: 40, unit: 'litres' },
        { zone_id: zone2, quantity: 60, unit: 'litres' },
      ],
      species: [],
    },
  })
  expect(water.ok(), await water.text()).toBeTruthy()
  const task = await request.put(`/api/tasks/${randomUUID()}`, {
    data: { plot_id: null, zone_id: zone, title: `Mondar ${stamp}`, description: null, kind: 'other', status: 'open', due_on: null, resolved_by_activity_id: null },
  })
  expect(task.ok(), await task.text()).toBeTruthy()
  const sp = await request.put(`/api/species/${randomUUID()}`, { data: { scientific_name: `Castanea sativa ${stamp}`, common_name: 'castanheiro', notes: null } })
  expect(sp.ok()).toBeTruthy()

  // tasks: where each task is, its zone and plot in Alegreya italic; the plot chips too
  await page.goto('/tasks')
  const row = page.locator('li.task', { hasText: `Mondar ${stamp}` })
  await expect(row).toContainText(`Z1 Ninhos, ${plotName}`)
  expect(await fontOf(row.locator('.place', { hasText: 'Ninhos' }))).toBe('Alegreya italic')
  expect(await fontOf(page.locator('.tasks__plots .place', { hasText: plotName }))).toBe('Alegreya italic')
  await shotWhole(page, 'screens-tasks')

  // the plot: its name as the title, the log as sentences naming the zones
  await page.goto(`/plots/${plotId}`)
  const title = page.getByRole('heading', { level: 1, name: plotName })
  expect(await fontOf(title)).toBe('Alegreya italic')
  await expect(page.getByText('2 zonas', { exact: false }).first()).toBeVisible()
  const recent = page.getByRole('region', { name: 'Últimos registos' }).getByRole('link')
  await expect(recent).toContainText(/Rega em (Ninhos e Pomar velho|Pomar velho e Ninhos), 100 litros/)
  expect(await fontOf(recent.locator('.place').first())).toBe('Alegreya italic')
  await shotWhole(page, 'screens-plot')

  // stats: the plot's name heads its part; the numbers are a list (not boxes), the dates a table
  await page.goto('/stats')
  const part = page.getByRole('region', { name: plotName })
  await expect(part).toBeVisible()
  expect(await fontOf(part.getByRole('heading').locator('.place'))).toBe('Alegreya italic')
  await expect(part.locator('dl.figures dt', { hasText: 'zonas' }).first()).toBeVisible()
  await expect(page.getByRole('table', { name: 'Por parcela' })).toBeVisible()
  await shotWhole(page, 'screens-stats')

  // species: the list, then the form
  await page.goto('/species')
  await expect(page.getByRole('button', { name: `Editar Castanea sativa ${stamp}` })).toContainText('Ainda não foi usada')
  await shotWhole(page, 'screens-species')
  await page.getByRole('button', { name: `Editar Castanea sativa ${stamp}` }).click()
  await expect(page.getByRole('heading', { name: 'Editar espécie' })).toBeVisible()
  await shot(page, 'screens-species-form')

  // field setup: the steps say "Passo 2 de 2" (no "2 ·"), the line in words (no arrow)
  await page.goto('/field')
  await expect(page.getByRole('heading', { name: 'Passo 2 de 2 Marcar a escala' })).toBeVisible()
  await expect(page.getByText(/^Linha de \d+ px/)).toBeVisible()
  await shotWhole(page, 'screens-field')

  await page.goto('/more')
  await shot(page, 'screens-more')

  // the draw menu: each choice with its hint under it, the plots by name
  await page.goto('/')
  await page.getByRole('button', { name: 'Desenhar' }).click()
  const menu = page.getByRole('region', { name: 'Desenhar' })
  const edit = menu.getByRole('button', { name: `Editar ${plotName}` })
  await expect(edit).toBeVisible()
  expect(await fontOf(edit.locator('.place'))).toBe('Alegreya italic')
  await shot(page, 'screens-draw-menu')
})
