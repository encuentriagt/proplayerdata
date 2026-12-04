import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Temporadas: si la actual no es la que incluye hoy, se avisa y se puede marcar con un clic', async ({ page }) => {
  mockApi(page, 'org_admin')
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('admin@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  // Como en el caso real: «temporada 2025» marcada como actual, aunque hoy cae en 2026-2027
  const seasons = [
    { id: 2, name: 'temporada 2025', starts_on: '2025-01-15', ends_on: '2025-10-31', is_current: true },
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
  await expect(page.getByText(/Hoy está dentro de las fechas de Temporada 2026-2027, pero la actual es Temporada 2025/)).toBeVisible()
  await page.getByRole('button', { name: 'Marcar Temporada 2026-2027 como actual' }).click()
  await expect.poll(() => patched).toEqual([{ is_current: true }])
})
