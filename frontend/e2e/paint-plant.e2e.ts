import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ensureField, putPlot, putZone, rect, shot } from './helpers.ts'

/** Logging by painting: Plantar and Semear with their second step (plantar.html), and Outro. */

async function putSpecies(request: APIRequestContext, common: string, scientific: string) {
  const id = randomUUID()
  const res = await request.put(`/api/species/${id}`, { data: { scientific_name: scientific, common_name: common, notes: null } })
  expect(res.ok()).toBe(true)
  return id
}

type Entry = { id: string; type: string; notes: string | null; zones: { zone_id: string; quantity: number | null; unit: string | null }[]; species: { species_id: string; quantity: number | null; unit: string | null }[] }
async function entryOn(request: APIRequestContext, zoneId: string, type: string) {
  const all = (await (await request.get('/api/activities?limit=5000')).json()) as Entry[]
  return all.find((e) => e.type === type && e.zones.some((z) => z.zone_id === zoneId))
}

async function openPlot(page: Page, plotName: string) {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Parcela no mapa' }).selectOption({ label: plotName })
  await page.waitForTimeout(500) // the fit's animation
}

/** 44 px or more each way, for a thumb. */
async function expectTappable(page: Page, names: string[]) {
  for (const name of names) {
    const box = (await page.getByRole('button', { name, exact: true }).first().boundingBox())!
    expect(box.width, name).toBeGreaterThanOrEqual(44)
    expect(box.height, name).toBeGreaterThanOrEqual(44)
  }
}

test('plants by painting: trees per zone, species, the warning for trees left, back keeps the zones', async ({ page, request }) => {
  test.setTimeout(60_000)
  await ensureField(request)
  const n = Date.now() % 100000
  const plotName = `Parcela plantar ${n}`
  const plotId = await putPlot(request, plotName, rect(40, 420, 520, 300))
  // the specs share one database: names carry n, so no other spec's locator matches them
  const covasName = `Covas de outubro ${n}`
  const linhaName = `Linha da encosta ${n}`
  const covas = await putZone(request, plotId, covasName, rect(60, 440, 260, 260))
  const linha = await putZone(request, plotId, linhaName, rect(340, 440, 200, 260))
  const pinheiro = await putSpecies(request, `pinheiro-manso ${n}`, `Pinus pinea ${n}`)
  const alfarrobeira = await putSpecies(request, `alfarrobeira ${n}`, `Ceratonia siliqua ${n}`)

  await openPlot(page, plotName)
  const tools = page.getByRole('group', { name: 'Registar o que fizeste' })
  await tools.getByRole('button', { name: 'Plantar' }).click()
  await expect(page.getByText('Toca nas zonas onde plantaste')).toBeVisible()
  const blob = (name: string) => page.getByRole('button', { name: new RegExp(`^Z\\d+ ${name}, `) })
  await blob(covasName).click()
  await blob(linhaName).click()
  await expect(page.getByText('A plantar 2 zonas')).toBeVisible()
  await expect(page.locator(`path.map-zone--${covas}`)).toHaveAttribute('fill', '#3E8E3A')
  await shot(page, 'paint-plant-painting')
  await page.getByRole('button', { name: 'Continuar com 2 zonas' }).click()

  const form = page.getByRole('form', { name: 'Plantar em 2 zonas' })
  await expect(form).toBeVisible()
  await form.getByRole('button', { name: `Mais uma árvore em ${covasName}` }).click()
  await expect(form.getByRole('textbox', { name: `Árvores em ${covasName}` })).toHaveValue('1')
  await form.getByRole('textbox', { name: `Árvores em ${covasName}` }).fill('32')
  await form.getByRole('textbox', { name: `Árvores em ${linhaName}` }).fill('12')
  await expect(form).toContainText('44 árvores ainda sem espécie')
  await form.getByRole('button', { name: `pinheiro-manso ${n}` }).click()
  await expect(form.getByRole('textbox', { name: `Quantas árvores de pinheiro-manso ${n}?` })).toHaveValue('44')
  await form.getByRole('textbox', { name: `Quantas árvores de pinheiro-manso ${n}?` }).fill('28')
  await form.getByRole('button', { name: `alfarrobeira ${n}` }).click()
  await expect(form.getByRole('textbox', { name: `Quantas árvores de alfarrobeira ${n}?` })).toHaveValue('16')
  await expect(form).toContainText('Todas as 44 árvores têm espécie')
  await expectTappable(page, ['Voltar às zonas pintadas', `Menos uma árvore em ${covasName}`, `Mais uma árvore em ${linhaName}`, `pinheiro-manso ${n}`, 'Mudar o dia', 'Acrescentar uma nota', 'Guardar plantação'])
  // the painted zones stay in sight above the sheet
  const zoneBox = (await page.locator(`path.map-zone--${covas}`).boundingBox())!
  const formBox = (await form.boundingBox())!
  expect(zoneBox.y + zoneBox.height / 2).toBeLessThan(formBox.y)
  await shot(page, 'paint-plant-step')
  await form.getByRole('textbox', { name: `Quantas árvores de alfarrobeira ${n}?` }).fill('12')
  await expect(form).toContainText('4 árvores ainda sem espécie')
  await shot(page, 'paint-plant-warning')

  // back: still painting both zones; forward again: the counts are still there
  await form.getByRole('button', { name: 'Voltar às zonas pintadas' }).click()
  await expect(page.getByText('A plantar 2 zonas')).toBeVisible()
  await expect(blob(linhaName)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Continuar com 2 zonas' }).click()
  await expect(form.getByRole('textbox', { name: `Árvores em ${covasName}` })).toHaveValue('32')
  await form.getByRole('button', { name: 'Guardar plantação' }).click()

  await expect(page.getByText(`Plantação guardada em ${covasName} e ${linhaName}.`)).toBeVisible()
  await expect(form).toBeHidden()
  await expect(blob(covasName)).toHaveAccessibleName(/plantada$/)
  await shot(page, 'paint-plant-saved')
  await expect.poll(() => entryOn(request, covas, 'planting')).toBeTruthy()
  const saved = (await entryOn(request, covas, 'planting'))!
  expect(saved.zones).toEqual(
    expect.arrayContaining([
      { zone_id: covas, quantity: 32, unit: 'trees' },
      { zone_id: linha, quantity: 12, unit: 'trees' },
    ]),
  )
  expect(saved.species).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ species_id: pinheiro, quantity: 28, unit: 'trees' }),
      expect.objectContaining({ species_id: alfarrobeira, quantity: 12, unit: 'trees' }),
    ]),
  )
})

test('sows in sementes, and Outro logs a fertilising and another activity', async ({ page, request }) => {
  test.setTimeout(60_000)
  await ensureField(request)
  const n = Date.now() % 100000
  const plotName = `Parcela semear ${n}`
  const plotId = await putPlot(request, plotName, rect(640, 420, 400, 300))
  const canteiroName = `Canteiro das bolotas ${n}`
  const canteiro = await putZone(request, plotId, canteiroName, rect(660, 440, 360, 260))
  const freixo = await putSpecies(request, `freixo ${n}`, `Fraxinus angustifolia ${n}`)

  await openPlot(page, plotName)
  const tools = page.getByRole('group', { name: 'Registar o que fizeste' })
  const blob = page.getByRole('button', { name: new RegExp(`^Z\\d+ ${canteiroName}, `) })
  await tools.getByRole('button', { name: 'Semear' }).click()
  await blob.click()
  await expect(page.getByText('A semear 1 zona')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar com 1 zona' }).click()
  const sow = page.getByRole('form', { name: `Semear em ${canteiroName}` })
  await expect(sow.getByRole('radio', { name: 'covas' })).toBeChecked()
  await sow.getByText('sementes', { exact: true }).click()
  await sow.getByRole('textbox', { name: `Sementes em ${canteiroName}` }).fill('300')
  await sow.getByRole('button', { name: `freixo ${n}` }).click()
  await sow.getByRole('textbox', { name: `Quantas sementes de freixo ${n}?` }).fill('40')
  await shot(page, 'paint-sow-step')
  await sow.getByRole('button', { name: 'Guardar sementeira' }).click()
  await expect(page.getByText(`Sementeira guardada em ${canteiroName}.`)).toBeVisible()
  await expect(blob).toHaveAccessibleName(/semeada$/)
  await expect.poll(() => entryOn(request, canteiro, 'sowing')).toBeTruthy()
  const sown = (await entryOn(request, canteiro, 'sowing'))!
  expect(sown.zones).toEqual([{ zone_id: canteiro, quantity: 300, unit: 'seeds' }])
  expect(sown.species).toEqual([expect.objectContaining({ species_id: freixo, quantity: 40, unit: 'seeds' })])

  // Outro, Adubar, with kg
  await tools.getByRole('button', { name: 'Outro' }).click()
  await blob.click()
  await expect(page.getByText('Outro trabalho em 1 zona')).toBeVisible()
  await page.getByRole('button', { name: 'Adubar' }).click()
  const feed = page.getByRole('form', { name: 'Guardar a adubação' })
  await feed.getByRole('button', { name: 'Acrescentar kg' }).click()
  await feed.getByLabel(`${canteiroName}, kg`).fill('5')
  await expectTappable(page, ['Adubar', 'Outra atividade', 'Guardar adubação'])
  await shot(page, 'paint-other-fertilise')
  await feed.getByRole('button', { name: 'Guardar adubação' }).click()
  await expect(page.getByText(`Adubação guardada em ${canteiroName}.`)).toBeVisible()
  await expect.poll(() => entryOn(request, canteiro, 'fertilizing')).toBeTruthy()
  expect((await entryOn(request, canteiro, 'fertilizing'))!.zones).toEqual([{ zone_id: canteiro, quantity: 5, unit: 'kg' }])

  // Outro, another activity: the note is needed
  await tools.getByRole('button', { name: 'Outro' }).click()
  await blob.click()
  await page.getByRole('button', { name: 'Outra atividade' }).click()
  const other = page.getByRole('form', { name: 'Guardar a atividade' })
  await other.getByRole('button', { name: 'Guardar atividade' }).click()
  await expect(other.getByRole('alert')).toHaveText('Escreve na nota o que fizeste.')
  await other.getByRole('textbox', { name: 'Nota: o que fizeste?' }).fill('Cortei as silvas')
  await shot(page, 'paint-other-activity')
  await other.getByRole('button', { name: 'Guardar atividade' }).click()
  await expect(page.getByText(`Atividade guardada em ${canteiroName}.`)).toBeVisible()
  await expect.poll(async () => (await entryOn(request, canteiro, 'other'))?.notes).toBe('Cortei as silvas')
})
