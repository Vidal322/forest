import { randomUUID } from 'node:crypto'
import { expect, test, type Locator } from '@playwright/test'
import { ensureField, mapSettled, putPlot, putZone, rect, shot } from './helpers.ts'

/** Logging by painting: the water tool on the map (regar.html). */

async function centre(l: Locator) {
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

test('waters zones by painting them on the map, closes the water task, and undoes it', async ({ page, request, context }) => {
  test.setTimeout(60_000)
  await ensureField(request)
  const plotName = `Parcela regar ${Date.now() % 100000}`
  const plotId = await putPlot(request, plotName, rect(640, 40, 520, 300))
  const west = await putZone(request, plotId, 'Faixa do poço', rect(660, 60, 150, 260))
  const north = await putZone(request, plotId, 'Encosta do sol', rect(840, 60, 300, 260))
  const nest = await putZone(request, plotId, 'Ninho do poço', rect(960, 150, 70, 70)) // inside Encosta do sol
  // sown long ago and never watered: por regar
  const sown = await request.put(`/api/activities/${randomUUID()}`, {
    data: {
      type: 'sowing',
      performed_on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(Date.now() - 40 * 86_400_000)),
      notes: null,
      species: [],
      zones: [{ zone_id: west, quantity: null, unit: null }],
    },
  })
  expect(sown.ok()).toBe(true)
  const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(Date.now() - 2 * 86_400_000))
  const taskId = randomUUID()
  const taskRes = await request.put(`/api/tasks/${taskId}`, {
    data: { plot_id: null, zone_id: west, title: 'Falta regar a faixa', description: null, kind: 'water', status: 'open', due_on: due, resolved_by_activity_id: null },
  })
  expect(taskRes.ok()).toBe(true)

  await page.goto('/')
  await page.getByRole('combobox', { name: 'Parcela no mapa' }).selectOption({ label: plotName })
  await mapSettled(page)
  const tools = page.getByRole('group', { name: 'Registar o que fizeste' })
  const westArea = page.locator(`path.map-zone--${west}`)
  // the plot is fitted clear of the tools under the map (not behind them, nor low with a band above)
  const dockTop = async () => (await page.locator('.paint-dock').boundingBox())!.y
  const before = (await westArea.boundingBox())!
  // the zones (as far in from the plot's top as from its bottom) sit midway between the plot switcher's room on top
  // and the map's buttons above the tools
  const mapTop = (await page.locator('.leaflet-container').boundingBox())!.y
  const above = before.y - (mapTop + 150)
  const below = (await dockTop()) - 72 - (before.y + before.height)
  expect(above).toBeGreaterThan(0)
  expect(Math.abs(above - below)).toBeLessThan(12)
  await expect(tools.getByRole('button')).toHaveText(['Regar', 'Plantar', 'Semear', 'Outro'])
  for (const b of await tools.getByRole('button').all()) {
    const box = (await b.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await shot(page, 'paint-water-tools')

  await tools.getByRole('button', { name: 'Regar' }).click()
  await expect(page.getByText('Toca nas zonas que regaste')).toBeVisible()
  const blob = (name: string) => page.getByRole('button', { name: new RegExp(`^Z\\d+ ${name}, `) })
  // tap the zones themselves (not only their blobs)
  const at = await centre(westArea)
  await page.mouse.click(at.x, at.y + 40)
  await expect(page.getByText('A regar 1 zona')).toBeVisible()
  await expect(blob('Faixa do poço')).toHaveAttribute('aria-pressed', 'true')
  await expect(westArea).toHaveAttribute('fill', '#2D7FE0')
  await blob('Encosta do sol').click()
  await expect(page.getByText('A regar 2 zonas')).toBeVisible()
  // inside the painted big zone, the small one wins the tap
  const nestAt = await centre(page.locator(`path.map-zone--${nest}`))
  await page.mouse.click(nestAt.x + 20, nestAt.y + 20)
  await expect(page.getByText('A regar 3 zonas')).toBeVisible()
  await expect(blob('Ninho do poço')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Tirar a última' }).click()
  await expect(page.getByText('A regar 2 zonas')).toBeVisible()
  await expect(blob('Ninho do poço')).toHaveAttribute('aria-pressed', 'false')

  const form = page.getByRole('form', { name: 'Guardar a rega' })
  await expect(form).toContainText(/^Hoje, /)
  const tick = form.getByRole('checkbox', { name: /Falta regar a faixa/ })
  await expect(tick).toBeChecked()
  await expect(form).toContainText('com 2 dias de atraso')
  await shot(page, 'paint-water-painting')
  await form.getByRole('button', { name: 'Acrescentar litros' }).click()
  await form.getByLabel(/Faixa do poço, litros/).fill('40')
  await shot(page, 'paint-water-litres')
  await form.getByRole('button', { name: 'Guardar rega' }).click()

  const toast = page.getByText(/^Rega guardada em Faixa do poço e Encosta do sol\. Tarefa feita: Falta regar a faixa\./)
  await expect(toast).toBeVisible()
  await expect(form).toBeHidden()
  await expect(blob('Faixa do poço')).toHaveAccessibleName(/regada$/)
  await expect(blob('Encosta do sol')).toHaveAccessibleName(/regada$/)
  // the map has its height back and the plot is where it was before painting
  await mapSettled(page)
  const after = (await westArea.boundingBox())!
  expect(Math.abs(after.y - before.y)).toBeLessThan(3)
  expect(Math.abs(after.height - before.height)).toBeLessThan(3)
  expect(after.y + after.height).toBeLessThan(await dockTop())
  await shot(page, 'paint-water-saved')
  const entries = (await (await request.get('/api/activities?limit=5000')).json()) as { id: string; zones: { zone_id: string; quantity: number | null }[] }[]
  const saved = entries.find((e) => e.zones.some((z) => z.zone_id === west))!
  expect(saved.zones).toEqual(expect.arrayContaining([expect.objectContaining({ zone_id: west, quantity: 40 }), expect.objectContaining({ zone_id: north, quantity: null })]))

  // Anular: the entry goes and the task is open again
  await page.getByRole('button', { name: 'Anular' }).click()
  await expect(page.getByText('Rega anulada.')).toBeVisible()
  await expect(blob('Faixa do poço')).toHaveAccessibleName(/por regar$/)
  await expect
    .poll(async () => ((await (await request.get('/api/tasks')).json()) as { id: string; status: string }[]).find((t) => t.id === taskId)?.status)
    .toBe('open')

  // the dry-zones banner opens the tool with them; offline the watering waits on the phone and counts as saved
  await context.setOffline(true)
  await page.getByRole('button', { name: /zonas? por regar:/ }).click()
  await expect(page.getByText(/^A regar \d+ zonas?$/)).toBeVisible()
  await expect(blob('Faixa do poço')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Guardar rega' }).click()
  await expect(page.getByText(/Vai ser enviada quando houver rede\./)).toBeVisible()
  await expect(blob('Faixa do poço')).toHaveAccessibleName(/regada$/)
  await shot(page, 'paint-water-offline')
  await context.setOffline(false)
  await expect(page.getByText(/à espera de rede/)).toBeHidden({ timeout: 15_000 })
})

test('the zone sheet paints its zone with no tool yet, and the list picks zones without the photo', async ({ page, request }) => {
  await ensureField(request)
  const plotName = `Parcela lista ${Date.now() % 100000}`
  const plotId = await putPlot(request, plotName, rect(640, 400, 400, 300))
  await putZone(request, plotId, 'Canteiro alto', rect(660, 420, 150, 150))
  await putZone(request, plotId, 'Socalco baixo', rect(840, 420, 150, 150))
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Parcela no mapa' }).selectOption({ label: plotName })
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: /^Z\d+ Canteiro alto, / }).click()
  await page.getByRole('region', { name: 'Canteiro alto' }).getByRole('button', { name: 'Registar', exact: true }).click()
  await expect(page.getByText('1 zona escolhida')).toBeVisible()
  await shot(page, 'paint-water-from-sheet')
  await page.getByRole('group', { name: 'Registar o que fizeste' }).getByRole('button', { name: 'Regar' }).click()
  await expect(page.getByText('A regar 1 zona')).toBeVisible()
  await page.getByRole('button', { name: 'Escolher da lista' }).click()
  await page.getByRole('group', { name: plotName }).getByRole('checkbox', { name: /Socalco baixo/ }).check()
  await expect(page.getByText('A regar 2 zonas')).toBeVisible()
  await shot(page, 'paint-water-list')
  await page.getByRole('button', { name: 'Cancelar e voltar ao mapa sem guardar' }).click()
  await expect(page.getByText(/A regar/)).toBeHidden()
  await expect(page.getByRole('button', { name: 'Desenhar' })).toBeVisible()
})

test('an old /log link opens the map with the water tool and its zones painted; there is no Log tab', async ({ page, request }) => {
  await ensureField(request)
  const n = Date.now() % 100000
  const plotId = await putPlot(request, `Parcela antiga ${n}`, rect(640, 400, 300, 200))
  const name = `Zona do marcador ${n}`
  const zone = await putZone(request, plotId, name, rect(660, 420, 200, 160))

  await page.goto(`/log?zone=${zone}`)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('A regar 1 zona')).toBeVisible()
  const tools = page.getByRole('group', { name: 'Registar o que fizeste' })
  await expect(tools.getByRole('button', { name: 'Regar' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: new RegExp(`^Z\\d+ ${name}, `) })).toHaveAttribute('aria-pressed', 'true')
  const tabs = page.getByRole('navigation', { name: 'Principal' }).last()
  await expect(tabs.getByRole('link')).toHaveText(['Mapa', /^Tarefas/, 'Mais'])
  await shot(page, 'paint-water-old-link')

  await page.goto('/log')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('Toca nas zonas que regaste')).toBeVisible()
})
