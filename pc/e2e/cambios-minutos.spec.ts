import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Cambios: «Sale» con los titulares, «Entra» con el resto y minutos calculados solos', async ({ page }) => {
  const api = mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 - 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    return (await r.json()).data.id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  await expect(page.getByRole('heading', { name: 'Jugadores' })).toBeVisible()

  // Ana titular, Luis suplente
  const starter = async (name: string, label: 'Titular' | 'Tit.' | 'Suplente' | 'Sup.') => {
    const group = page.getByRole('group', { name: `Titular o suplente: ${name}` }).filter({ visible: true })
    if (!(await group.count())) await page.locator('button[aria-expanded]', { hasText: name }).click()
    await group.getByRole('button', { name: new RegExp(`^${label.replace('.', '\\.')}`) }).click()
  }
  const mobile = (await page.getByRole('group', { name: 'Titular o suplente: Ana López' }).filter({ visible: true }).count()) === 0
  await starter('Ana López', mobile ? 'Titular' : 'Tit.')
  await starter('Luis Pérez', mobile ? 'Suplente' : 'Sup.')

  const cambios = page.getByRole('region', { name: /Cambios/ })
  await expect(cambios.getByLabel('Duración del partido (min)')).toHaveValue('80')
  await cambios.getByRole('button', { name: 'Agregar cambio' }).click()

  // Sale primero (solo titulares en la cancha) y Entra después (el resto)
  const labels = await cambios.locator('li .label').allTextContents()
  expect(labels.slice(0, 2)).toEqual(['Sale', 'Entra'])
  const sale = cambios.getByLabel('Sale')
  const entra = cambios.getByLabel('Entra')
  await expect(sale.locator('option')).toHaveText(['—', '#9 Ana López'])
  await expect(entra.locator('option')).toHaveText(['—', '#1 Luis Pérez'])
  await sale.selectOption({ label: '#9 Ana López' })
  await entra.selectOption({ label: '#1 Luis Pérez' })
  await cambios.getByLabel('Minuto').fill('10')

  // Hasta guardarlo, el cambio no cuenta: Ana sigue en la cancha y Luis no aparece
  const minutos = page.getByRole('region', { name: 'Minutos jugados' })
  await expect(minutos.getByLabel('Ana López: 80 minutos al final')).toBeVisible()
  await expect(minutos.getByText('Luis Pérez')).toHaveCount(0)
  await expect(cambios.getByText('Los cambios sin guardar no cuentan')).toBeVisible()
  await cambios.getByRole('button', { name: 'Guardar cambio' }).click()
  await expect(cambios.getByRole('listitem', { name: "Cambio 1: sale #9 Ana López, entra #1 Luis Pérez, minuto 10" })).toBeVisible()
  await expect(cambios.getByRole('combobox', { name: 'Sale', exact: true })).toHaveCount(0)

  await expect(minutos.getByLabel('Ana López: 10 minutos')).toBeVisible()
  await expect(minutos.getByLabel('Luis Pérez: 70 minutos')).toBeVisible()
  await expect(minutos.getByText("Titular, salió al 10'")).toBeVisible()
  await expect(minutos.getByText("Entró al 10' · en la cancha")).toBeVisible()

  // Con tiempo extra, cambia la duración y los minutos de quien terminó en la cancha
  await cambios.getByLabel('Duración del partido (min)').fill('90')
  await expect(minutos.getByLabel('Luis Pérez: 80 minutos')).toBeVisible()

  await page.getByRole('button', { name: 'Publicar resultado' }).click()
  await page.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  await expect(minutos.getByText("Entró al 10', hasta el final")).toBeVisible()
  const sheet = api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!
  expect(sheet.body.lineup).toEqual(expect.arrayContaining([
    expect.objectContaining({ player_id: 15, is_starter: true, minutes_played: 10 }),
    expect.objectContaining({ player_id: 18, is_starter: false, minutes_played: 80 }),
  ]))
  expect(sheet.body.actions).toEqual(expect.arrayContaining([{ type: 'sub_in', player_id: 18, related_player_id: 15, minute: 10 }]))
  expect(JSON.stringify(sheet.body)).not.toContain('minutes_manual')
})

test('Reloj: «Iniciar partido» llena el minuto de los cambios y «Finalizar partido» publica', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-30T10:00:00-06:00') })
  const api = mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: '2026-11-30 10:00', opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    return (await r.json()).data.id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  const reloj = page.getByRole('region', { name: 'Reloj del partido' })
  await reloj.getByRole('button', { name: 'Iniciar partido' }).click()
  await expect(reloj.getByText("1'")).toBeVisible()
  await expect(reloj.getByText(/1\.er tiempo/)).toBeVisible()

  // 24 min después: minuto 25
  await page.clock.fastForward('24:00')
  await expect(reloj.getByText("25'")).toBeVisible()
  const cambios = page.getByRole('region', { name: /Cambios/ })
  await cambios.getByRole('button', { name: 'Agregar cambio' }).click()
  await expect(cambios.getByLabel('Minuto')).toHaveValue('25')

  // 2.º tiempo: el minuto sigue desde 41
  await cambios.getByRole('button', { name: 'Quitar' }).click()
  await reloj.getByRole('button', { name: 'Iniciar 2.º tiempo' }).click()
  await expect(reloj.getByText("41'")).toBeVisible()
  await expect(reloj.getByRole('button', { name: /Iniciar/ })).toHaveCount(0)

  // Al final de la ficha: «Finalizar partido»
  await page.getByRole('button', { name: 'Finalizar partido' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Finalizar el partido y publicar el resultado?' })
  await expect(dialog.getByText(/Quien sigue en la cancha suma hasta el minuto 80/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!.body.publish).toBe(true)
  await expect(page.getByRole('region', { name: 'Reloj del partido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toHaveCount(0)
})
