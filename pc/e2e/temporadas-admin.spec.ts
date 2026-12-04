import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Temporadas: si el admin eligió a mano otra actual, se avisa y se puede volver a la de hoy con un clic', async ({ page }) => {
  mockApi(page, 'org_admin')
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('admin@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  // Como en el caso real: «temporada 2025» marcada como actual, aunque hoy cae en 2026-2027
  const seasons = [
    { id: 2, name: 'temporada 2025', starts_on: '2025-01-15', ends_on: '2025-10-31', is_current: true, current_is_manual: true },
    { id: 1, name: 'Temporada 2026-2027', starts_on: '2026-07-01', ends_on: '2099-06-30', is_current: false },
  ]
  const patched: unknown[] = []
  await page.route(/\/api\/pc\/orgs\/colegio-demo\/seasons(\/\d+)?(\?.*)?$/, async (r) => {
    if (r.request().method() === 'PATCH') { patched.push(r.request().postDataJSON()); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { ...seasons[1], is_current: true } }) }) }
    if (/seasons(\?.*)?$/.test(r.request().url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: seasons }) })
    return r.fallback()
  })
  await page.goto('/colegio-demo/admin/temporadas')
  const lista = page.locator('ul.card')
  await expect(lista.getByText('En curso')).toBeVisible()
  await expect(lista.getByText('Elegida a mano · se cambia sola cuando empiece otra temporada')).toBeVisible()
  await expect(page.getByText(/La actual es Temporada 2025, elegida a mano, pero hoy está dentro de las fechas de Temporada 2026-2027/)).toBeVisible()
  await page.getByRole('button', { name: 'Marcar Temporada 2026-2027 como actual' }).click()
  await expect.poll(() => patched).toEqual([{ is_current: true }])
})

test('Temporadas: con la actual automática no hay aviso; al editar la actual no se fija a mano', async ({ page }) => {
  mockApi(page, 'org_admin')
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('admin@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const seasons = [
    { id: 1, name: 'Temporada 2026-2027', starts_on: '2026-07-01', ends_on: '2099-06-30', is_current: true, current_is_manual: false },
    { id: 2, name: 'temporada 2025', starts_on: '2025-01-15', ends_on: '2025-10-31', is_current: false },
  ]
  const patched: unknown[] = []
  await page.route(/\/api\/pc\/orgs\/colegio-demo\/seasons(\/\d+)?(\?.*)?$/, async (r) => {
    if (r.request().method() === 'PATCH') { patched.push(r.request().postDataJSON()); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: seasons[0] }) }) }
    if (/seasons(\?.*)?$/.test(r.request().url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: seasons }) })
    return r.fallback()
  })
  await page.goto('/colegio-demo/admin/temporadas')
  await expect(page.locator('ul.card').getByText('Automática por fechas')).toBeVisible()
  await expect(page.getByText(/elegida a mano, pero/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Editar Temporada 2026-2027' }).click()
  await expect(page.getByText('Es la temporada actual (automática por fechas).')).toBeVisible()
  await page.getByLabel('Nombre').fill('Temporada 2026-27')
  await page.getByRole('button', { name: /Guardar/ }).click()
  await expect.poll(() => patched.length).toBe(1)
  expect(patched[0]).not.toHaveProperty('is_current')
})
