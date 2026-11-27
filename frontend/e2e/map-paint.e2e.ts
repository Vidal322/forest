import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Locator } from '@playwright/test'
import { ensureField, putPlot, putZone, rect, shot } from './helpers.ts'

/** The map as a photo with paint marks: blobs with the zone codes, hatched dry zones, the plot switcher, the banner. */

const lisbonDay = (daysAgo: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(Date.now() - daysAgo * 86_400_000))

async function log(request: APIRequestContext, type: string, zoneId: string, daysAgo: number) {
  const res = await request.put(`/api/activities/${randomUUID()}`, {
    data: { type, performed_on: lisbonDay(daysAgo), notes: null, species: [], zones: [{ zone_id: zoneId, quantity: null, unit: null }] },
  })
  if (!res.ok()) throw new Error(`activity: ${res.status()} ${await res.text()}`)
}

async function centre(l: Locator) {
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }
}

test('the map shows each zone’s code in a paint blob, dry zones hatched, a plot switcher and the dry-zones banner', async ({ page, request }) => {
  test.setTimeout(60_000)
  await ensureField(request)
  const plotName = `Parcela pintar ${Date.now() % 100000}`
  const plotId = await putPlot(request, plotName, rect(20, 560, 620, 230))
  const dry = await putZone(request, plotId, 'Faixa oeste', rect(40, 580, 150, 190))
  const wet = await putZone(request, plotId, 'Clareira', rect(220, 580, 170, 100))
  await putZone(request, plotId, 'Ninhos feitos', rect(420, 580, 200, 190))
  const small = await putZone(request, plotId, 'Ninho novo', rect(460, 620, 70, 60))
  const path = randomUUID()
  expect(
    (await request.put(`/api/zones/${path}`, { data: { plot_id: plotId, label: 'Linha do caminho', kind: 'path', geom: rect(220, 700, 170, 60), notes: null } })).ok(),
  ).toBe(true)
  await log(request, 'sowing', dry, 40)
  await log(request, 'watering', wet, 0)
  await log(request, 'sowing', small, 1)
  const task = await request.put(`/api/tasks/${randomUUID()}`, {
    data: { plot_id: null, zone_id: wet, title: 'Limpar a clareira', description: null, kind: 'other', status: 'open', due_on: null, resolved_by_activity_id: null },
  })
  expect(task.ok()).toBe(true)

  await page.goto('/')
  const picker = page.getByRole('combobox', { name: 'Parcela no mapa' })
  await expect(picker).toHaveValue('all')
  await picker.selectOption({ label: plotName })
  // the banner covers the chosen plot only
  const banner = page.getByRole('button', { name: /zonas? por regar:/ })
  await expect(banner).toHaveText('1 zona por regar: Faixa oeste. Toca para regar.')
  await expect(page.getByRole('link', { name: `Abrir ${plotName}` })).toHaveAttribute('href', `/plots/${plotId}`)

  await page.waitForTimeout(500) // the fit's animation
  // every zone has a visible blob with its code, 44 px to tap, on screen once the map fits the plot
  const blobs = {
    dry: page.getByRole('button', { name: /^Z\d+ Faixa oeste, por regar$/ }),
    wet: page.getByRole('button', { name: /^Z\d+ Clareira, regada$/ }),
    big: page.getByRole('button', { name: /^Z\d+ Ninhos feitos, sem nada$/ }),
    small: page.getByRole('button', { name: /^Z\d+ Ninho novo, semeada$/ }),
    path: page.getByRole('button', { name: /^Z\d+ Linha do caminho, caminho ou outro$/ }),
  }
  for (const [k, blob] of Object.entries(blobs)) {
    await expect(blob, k).toBeInViewport()
    const { b } = await centre(blob)
    expect(b.width, k).toBeGreaterThanOrEqual(44)
    expect(b.height, k).toBeGreaterThanOrEqual(44)
  }
  // the zone inside the big one: its own blob; the big one's blob sits clear of it
  const s = (await blobs.small.locator('i').boundingBox())!
  const g = (await blobs.big.locator('i').boundingBox())!
  const apart = s.x + s.width <= g.x || g.x + g.width <= s.x || s.y + s.height <= g.y || g.y + g.height <= s.y
  expect(apart, 'the two blobs do not overlap').toBe(true)
  // and the big zone's blob is outside the small zone, on its own ground
  const smallZone = (await page.locator(`path.map-zone--${small}`).boundingBox())!
  const gx = g.x + g.width / 2
  const gy = g.y + g.height / 2
  expect(gx > smallZone.x && gx < smallZone.x + smallZone.width && gy > smallZone.y && gy < smallZone.y + smallZone.height).toBe(false)
  // dry: hatched and outlined in orange
  await expect(page.locator(`path.map-zone--${dry}`)).toHaveAttribute('stroke', '#F26B1D')
  await expect(page.locator(`path.map-zone--${dry}`)).toHaveAttribute('fill', /^url\(#dry-/)
  await expect(page.locator(`path.map-zone--${wet}`)).toHaveAttribute('stroke', '#FFFFFF')
  // the zone over a bigger one: dashed
  await expect(page.locator(`path.map-zone--${small}`)).toHaveAttribute('stroke-dasharray', '5 4')
  await shot(page, 'map-paint')

  // a blob opens its zone's sheet: the code in the same blob, the name in Alegreya italic
  await blobs.small.click()
  const sheet = page.getByRole('region', { name: 'Ninho novo' })
  await expect(sheet).toBeVisible()
  expect(await sheet.getByRole('heading', { name: 'Ninho novo' }).evaluate((h) => getComputedStyle(h).fontFamily)).toContain('Alegreya')
  await shot(page, 'map-paint-sheet')
  await sheet.getByRole('button', { name: 'Fechar' }).click()

  // the legend explains blobs, hatching and painted fills
  await page.getByRole('button', { name: 'Legenda' }).click()
  await expect(page.getByRole('list', { name: 'Cores das manchas' })).toBeVisible()
  await shot(page, 'map-paint-legend')
  await page.getByRole('region', { name: 'Legenda' }).getByRole('button', { name: 'Fechar' }).click()

  // zoomed out, the blobs stay the same size and readable
  await page.getByRole('button', { name: 'Afastar' }).click()
  await page.getByRole('button', { name: 'Afastar' }).click()
  await page.waitForTimeout(400)
  const after = await centre(blobs.dry)
  expect(after.b.width).toBeGreaterThanOrEqual(44)
  await shot(page, 'map-paint-zoomed-out')

  // the banner opens the water tool with the dry zones painted
  await banner.click()
  await expect(page.getByText('A regar 1 zona')).toBeVisible()
  await expect(blobs.dry).toHaveAttribute('aria-pressed', 'true')
  // and the plot stays chosen next time
  await page.goto('/')
  await expect(page.getByRole('combobox', { name: 'Parcela no mapa' })).toHaveValue(plotId)
  await page.getByRole('link', { name: `Abrir ${plotName}` }).click()
  await expect(page).toHaveURL(new RegExp(`/plots/${plotId}$`))
})
