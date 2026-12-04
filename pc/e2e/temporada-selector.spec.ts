import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Temporadas: la actual marcada como «Actual»; al elegir una pasada se ven sus partidos, entrenos y equipos', async ({ page }) => {
  const api = mockApi(page)
  // El coach tiene un equipo de la temporada actual y otro de la temporada 2025
  const soccer = { id: 1, code: 'soccer', name: 'Soccer' }
  await page.route((u) => u.pathname.endsWith('/api/pc/orgs/colegio-demo/teams'), (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ data: [
      { id: 1, name: 'Sub-15 Masculino', category: 'Sub-15', gender: 'male', color: '#0B3D91', sport: soccer, season: null, can_manage: false },
      { id: 5, name: 'Sub-14 (2025)', category: 'Sub-14', gender: 'male', color: '#25984D', sport: soccer, season: { id: 2, name: '2025', starts_on: '2025-01-15', ends_on: '2025-10-31', is_current: false }, can_manage: false },
    ] }),
  }))
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  await page.evaluate(async () => {
    const post = (body: object) => fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    await post({ team_id: 5, type: 'match', starts_at: '2025-05-10 10:00', opponent_name: 'Liceo Viejo', publish: true, callups: [{ player_id: 15 }] })
    await post({ team_id: 5, type: 'training', starts_at: '2025-05-08 16:00', location: 'Cancha 2025', publish: true, callups: [{ player_id: 15 }] })
    const d = new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)
    await post({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Nuevo', publish: true, callups: [{ player_id: 15 }] })
  })
  await page.reload()

  // Antes de «Soccer»: la temporada actual con la marca «Actual»
  const picker = page.getByRole('button', { name: /^Temporada: 2026-2027 \(actual\)/ })
  await expect(picker).toBeVisible()
  await expect(picker).toContainText('Actual')
  await expect(page.getByText(/Liceo Nuevo/)).toBeVisible()
  // La ficha pendiente del partido de 2025 no aparece en la temporada actual
  await expect(page.getByText('No tiene partidos pendientes de ficha.')).toBeVisible()

  // Lista: la actual primero y todas las que ya empezaron (no la 2030, futura)
  await picker.click()
  const options = page.getByRole('listbox', { name: 'Elegir temporada' }).getByRole('option')
  await expect(options).toHaveCount(2)
  await expect(options.nth(0)).toContainText('2026-2027')
  await expect(options.nth(0)).toContainText('Actual')
  await expect(options.nth(1)).toContainText('2025')
  await expect(options.nth(1)).toContainText('Pasada')
  await options.nth(1).getByRole('button').click()
  // Con la temporada pasada se piden sus eventos con season_id (v1.29), no por bloques de fechas

  // Inicio de la temporada pasada: aviso y lo que se jugó y entrenó
  await expect(page.getByText(/Está viendo: Temporada 2025/)).toBeVisible()
  await expect(page.getByRole('heading', { name: /Partidos \(1\)/ })).toBeVisible()
  await expect(page.getByText(/Liceo Viejo/)).toBeVisible()
  await expect(page.getByRole('heading', { name: /Entrenos \(1\)/ })).toBeVisible()
  await expect(page.getByText(/Liceo Nuevo/)).toHaveCount(0)
  const seasonCall = api.calls.find((c) => c.path.endsWith('/events') && c.query.get('season_id') === '2')
  expect(seasonCall?.query.get('page')).toBe('1')
  expect(api.calls.some((c) => c.path.endsWith('/seasons') && !c.query.get('mine'))).toBe(true)

  // Partidos: todos los de esa temporada, sin «Próximos/Anteriores» ni «Nuevo partido»
  await page.goto('/colegio-demo/partidos')
  await expect(page.locator('p', { hasText: /^Temporada 2025$/ })).toBeVisible()
  await expect(page.getByText(/Liceo Viejo/)).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Periodo' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Nuevo partido' })).toHaveCount(0)

  // Equipos: solo los de esa temporada
  await page.goto('/colegio-demo/equipos')
  await expect(page.getByText('Sub-14 (2025)')).toBeVisible()
  await expect(page.getByText('Sub-15 Masculino')).toHaveCount(0)

  // Volver a la actual
  await page.goto('/colegio-demo')
  await page.getByRole('button', { name: /^Volver a la actual/ }).click()
  await expect(page.getByText(/Liceo Nuevo/)).toBeVisible()
  await expect(page.getByText(/Está viendo:/)).toHaveCount(0)
})

test('Temporadas: el listado sale aunque el coach no tenga equipos en las pasadas', async ({ page }) => {
  mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const picker = page.getByRole('button', { name: /^Temporada: 2026-2027 \(actual\)\. Cambiar temporada/ })
  await picker.click()
  const options = page.getByRole('listbox', { name: 'Elegir temporada' }).getByRole('option')
  await expect(options).toHaveCount(2)
  await expect(options.nth(1)).toContainText('2025')
})
