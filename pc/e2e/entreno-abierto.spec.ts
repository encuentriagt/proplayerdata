import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'
import { fechaHora } from './helpers'

async function entrar(page: Page, email = 'coach@demo.gt') {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}
const manana = () => new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)

test('Entreno «Todos los jugadores» (admin): todos los equipos y los sin equipo, agrupados', async ({ page }) => {
  const api = mockApi(page, 'org_admin')
  await entrar(page, 'admin@demo.gt')
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await page.getByLabel('Equipo').selectOption('all')
  await fechaHora(page, manana(), '16:00')
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await expect(page.getByRole('region', { name: 'Sub-15 Masculino' }).getByRole('checkbox')).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'Básquet Juvenil' }).getByRole('checkbox', { name: /Marta Ruiz/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Sin equipo' }).getByRole('checkbox', { name: /Pedro Solís/ })).toBeVisible()
  await page.getByRole('button', { name: 'Convocar a todos' }).click()
  await expect(page.getByText(/4 de 4/)).toBeVisible()
  await page.getByRole('button', { name: 'Crear entreno' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText(/Se programó un entreno \(Todos los jugadores\): .*, 4:00 p\. m\./)).toBeVisible()
  await dlg.getByRole('button', { name: 'Crear y avisar' }).click()
  await expect(page.getByRole('heading', { name: 'Entrenamiento' })).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))!
  expect(post.body.audience).toBe('all')
  expect(post.body).not.toHaveProperty('team_id')
  expect(post.body.callups.map((c: { player_id: number }) => c.player_id).sort()).toEqual([15, 18, 30, 40])
  // Detalle: «Todos los jugadores» en lugar del equipo; la convocatoria muestra a los convocados
  await expect(page.getByText('Todos los jugadores').first()).toBeVisible()
  await page.getByRole('tab', { name: /Convocatoria/ }).click()
  await expect(page.getByRole('group', { name: 'Convocatoria de Pedro Solís' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Convocatoria de Marta Ruiz' })).toBeVisible()
})

test('Entreno «Sin equipo» (coach, recurrente): solo jugadores independientes; sale en Entrenos', async ({ page }) => {
  const api = mockApi(page, 'coach')
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await page.getByLabel('Equipo').selectOption('no_team')
  await fechaHora(page, manana(), '15:30')
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await expect(page.getByRole('checkbox')).toHaveCount(2) // «Se repite» + Pedro
  await page.getByRole('checkbox', { name: /Pedro Solís/ }).check()
  await page.getByRole('checkbox', { name: 'Se repite' }).check()
  await page.getByRole('button', { name: '1 mes' }).click()
  await page.getByRole('button', { name: /^Crear \d+ entrenos$/ }).click()
  await expect(page.getByRole('dialog').getByText(/Se programaron \d+ entrenos \(Sin equipo\): [a-zé]+, 3:30 p\. m\./)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: /^Crear \d+ y avisar$/ }).click()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events/series'))!
  expect(post.body).toMatchObject({ audience: 'no_team', callups: [{ player_id: 40, status: 'called' }] })
  expect(post.body).not.toHaveProperty('team_id')
  // Lista de Entrenos: aparecen aunque no tengan equipo ni deporte
  await page.goto('/colegio-demo/entrenos')
  await expect(page.getByText('Sin equipo').first()).toBeVisible()
})
