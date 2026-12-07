import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Tarjetas en vivo: al marcar una tarjeta se puede avisar a los padres del jugador (v1.37)', async ({ page }) => {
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
    const id = (await r.json()).data.id
    await fetch(`/api/pc/orgs/colegio-demo/events/${id}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: true }] }) })
    // El partido va por 22:40 (1.er tiempo): las jugadas toman el minuto 23
    await fetch(`/api/__test/clock/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periods: [{ period: 1, started_at: new Date(Date.now() - (22 * 60 + 40) * 1000).toISOString(), paused_at: null }] }) })
    return id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)

  // Marcar y quitar: el aviso pendiente desaparece
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()
  const aviso = page.getByRole('group', { name: 'Tarjeta amarilla para Ana López (min. 23)' })
  await expect(aviso).toBeVisible()
  await page.getByRole('button', { name: 'Quitar Amarilla a Ana López' }).first().click()
  await expect(aviso).toHaveCount(0)

  // Marcar y notificar: solo a los padres de Ana
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()
  await aviso.getByRole('button', { name: 'Notificar a sus padres' }).click()
  await expect(aviso.getByText('Se avisó a 2 padres.')).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/live-card')).at(-1)!
  // El aviso lleva el mismo minuto que la jugada
  expect(post.body).toEqual({ player_id: 15, card: 'yellow', minute: 23 })
  expect(post.headers['idempotency-key']).toBeTruthy()
  await aviso.getByRole('button', { name: 'Cerrar' }).click()
  await expect(aviso).toHaveCount(0)

  // «No avisar» descarta sin enviar
  await page.getByRole('button', { name: 'Agregar Amarilla a Luis Pérez' }).first().click()
  await page.getByRole('group', { name: /Tarjeta amarilla para Luis Pérez/ }).getByRole('button', { name: 'No avisar' }).click()
  await expect(page.getByRole('group', { name: /Tarjeta amarilla para Luis Pérez/ })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.endsWith('/live-card')).length).toBe(1)

  // «Minuto a minuto»: la jugada quedó en el 23'; se corrige a 25 (y la de Luis se deja sin minuto)
  const minAna = page.getByRole('spinbutton', { name: 'Minuto: Amarilla de Ana López' })
  await expect(minAna).toHaveValue('23')
  await minAna.fill('25')
  await page.getByRole('spinbutton', { name: 'Minuto: Amarilla de Luis Pérez' }).fill('')

  await page.getByRole('button', { name: 'Finalizar partido' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  const sheet = api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!
  expect(sheet.body.actions).toEqual(expect.arrayContaining([
    { stat_code: 'yellow_card', player_id: 15, value: 1, minute: 25, period: 1 },
    { stat_code: 'yellow_card', player_id: 18, value: 1 },
  ]))

  // Corrección sin cambiar el marcador (v1.39): solo se avisa a los padres de los jugadores con cambios
  await page.getByRole('button', { name: 'Agregar Gol a Luis Pérez' }).first().click()
  await page.getByRole('button', { name: 'Quitar Gol a Luis Pérez' }).first().click()
  await page.getByRole('button', { name: 'Agregar Asistencia de gol a Luis Pérez' }).first().click()
  await page.getByRole('button', { name: 'Enviar corrección' }).click()
  await expect(page.getByRole('dialog')).toContainText('Se avisará solo a los padres de los jugadores con cambios.')
})

test('Expulsión: la 2.ª amarilla (= roja) saca al jugador de la cancha y cuenta sus minutos hasta ahí', async ({ page }) => {
  mockApi(page)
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
    const id = (await r.json()).data.id
    await fetch(`/api/pc/orgs/colegio-demo/events/${id}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: true }] }) })
    await fetch(`/api/__test/clock/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periods: [{ period: 1, started_at: new Date(Date.now() - (22 * 60 + 40) * 1000).toISOString(), paused_at: null }] }) })
    return id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()
  // Una amarilla: sigue en la cancha
  await expect(page.getByRole('checkbox', { name: 'Ana López jugó' }).first()).toBeAttached()
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()

  // Segunda amarilla al 23': expulsada → sale de la lista en la cancha y aparece en «Minutos jugados»
  await expect(page.getByRole('checkbox', { name: 'Ana López jugó' })).toHaveCount(0)
  const minutos = page.getByRole('region', { name: 'Minutos jugados' })
  await expect(minutos.getByText("Titular, expulsado al 23'")).toBeVisible()
  await expect(minutos.getByLabel('Ana López: 23 minutos')).toBeVisible()

  // Corregir el minuto de la 2.ª amarilla recalcula sus minutos
  await page.getByRole('spinbutton', { name: 'Minuto: Amarilla de Ana López' }).last().fill('30')
  await expect(minutos.getByLabel('Ana López: 30 minutos')).toBeVisible()

  // Si fue un error: «Ver todos» y quitar la 2.ª amarilla → vuelve a la cancha
  await page.getByRole('button', { name: /^Ver todos/ }).click()
  await page.getByRole('button', { name: 'Quitar Amarilla a Ana López' }).first().click()
  await expect(minutos.getByText(/expulsado/)).toHaveCount(0)
})
