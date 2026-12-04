import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page, email: string) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

test('Dashboard del admin: cuántos partidos tienen la asistencia publicada, cuántos faltan y cuáles', async ({ page }) => {
  const api = mockApi(page, 'org_admin')
  await entrar(page, 'admin@demo.gt')
  // Tres partidos ya jugados del coach Carlos: uno completo, uno incompleto y uno sin asistencia
  await page.evaluate(async () => {
    const base = '/api/pc/orgs/colegio-demo/events'
    const d = (n: number) => new Date(Date.now() - 6 * 3600e3 - n * 864e5).toISOString().slice(0, 10)
    const crear = async (n: number, rival: string) => (await (await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d(n)} 10:00`, opponent_name: rival, publish: true, callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })).json()).data.id
    const asistencia = (id: number, records: object[]) => fetch(`${base}/${id}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records }) })
    const a = await crear(3, 'Liceo Uno'); await asistencia(a, [{ player_id: 15, status: 'present' }, { player_id: 18, status: 'late' }])
    const b = await crear(2, 'Liceo Dos'); await asistencia(b, [{ player_id: 15, status: 'present' }])
    await crear(1, 'Liceo Tres')
  })

  await page.goto('/colegio-demo/admin')
  await expect(page).toHaveURL(/\/admin\/dashboard$/)
  // Periodo: la temporada actual y también las que ya empezaron (sin «Temporada temporada»)
  const periodo = page.getByLabel('Periodo')
  await expect(periodo.locator('option')).toHaveText(['Temporada 2026-2027 (actual)', 'Temporada 2025', 'Este mes', 'Últimos 30 días', 'Elegir fechas'])
  await periodo.selectOption({ label: 'Temporada 2025' })
  await expect.poll(() => api.calls.filter((c) => c.path.endsWith('/reports/attendance')).at(-1)?.query.get('from')).toBe('2025-01-15')
  await periodo.selectOption('last30')
  await expect(page.getByText('Partidos jugados')).toBeVisible()
  const tile = (label: string) => page.locator('.card', { has: page.getByText(label, { exact: true }) })
  await expect(tile('Partidos jugados')).toContainText('3')
  await expect(tile('Con asistencia publicada')).toContainText('1')
  await expect(tile('Faltan')).toContainText('2')
  await expect(tile('Faltan')).toContainText('1 sin asistencia · 1 incompletas')
  await expect(tile('Cumplimiento')).toContainText('33 %')
  const call = api.calls.filter((c) => c.path.endsWith('/reports/attendance')).at(-1)!
  expect(call.query.get('type')).toBe('match')

  // Por coach: al entrar, en qué partidos falta
  const carlos = page.getByRole('button', { name: 'Carlos Coach: 1 de 3 con asistencia, faltan 2' })
  await carlos.click()
  // Separadas: Ingresadas y No ingresadas
  await expect(page.getByRole('heading', { name: 'Ingresadas (1)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No ingresadas (2)' })).toBeVisible()
  const ingresadas = page.getByRole('list', { name: 'Ingresadas de Carlos Coach' })
  await expect(ingresadas.getByRole('listitem')).toHaveCount(1)
  await expect(ingresadas.getByText(/Liceo Uno/)).toBeVisible()
  await expect(ingresadas.getByText('Ingresada · 2 de 2')).toBeVisible()
  const pendientes = page.getByRole('list', { name: 'Pendientes de Carlos Coach' })
  await expect(pendientes.getByRole('listitem')).toHaveCount(2)
  await expect(pendientes.getByText('Sin asistencia')).toBeVisible()
  await expect(pendientes.getByText('Incompleta · 1 de 2')).toBeVisible()
  await expect(pendientes.getByRole('link', { name: /Liceo Tres/ })).toHaveAttribute('href', /\/eventos\/\d+\?tab=asistencia$/)

  // Fechas a elegir: más de 400 días no se pide (la API lo rechaza)
  const llamadas = api.calls.filter((c) => c.path.endsWith('/reports/attendance')).length
  await page.getByLabel('Periodo').selectOption('custom')
  await page.getByLabel('Desde').fill('2025-01-01')
  await expect(page.getByText(/hasta 400 días/)).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/reports/attendance')).length).toBe(llamadas)
  await page.getByLabel('Periodo').selectOption('last30')

  // Descargar reporte: abre la impresión del navegador con todo desplegado
  await page.evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed++ } })
  await page.getByRole('button', { name: 'Descargar reporte' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  // El PDF (diseño propio, solo al imprimir): encabezado del colegio y primero lo que falta
  const pdf = page.getByTestId('reporte-pdf')
  await expect(pdf).toBeAttached()
  // Nombre del archivo al guardar: reporte_asistencia_ + fecha de descarga
  await expect(page).toHaveTitle(/^reporte_asistencia_\d{4}-\d{2}-\d{2}$/)
  await expect(pdf).toContainText('Reporte de asistencia registrada')
  await expect(pdf).toContainText('Colegio Demo ppd')
  const filas = await pdf.locator('table tbody td').allTextContents()
  expect(filas.findIndex((t) => t.startsWith('No ingresadas'))).toBeLessThan(filas.findIndex((t) => t.startsWith('Ingresadas')))
  await expect(pdf.getByText('vs Liceo Tres')).toBeAttached()
  // Al cerrar la impresión vuelve el título de siempre
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page).not.toHaveTitle(/reporte_asistencia/)
  await expect(pdf).not.toBeAttached()
})

test('Dashboard: el coach no lo ve', async ({ page }) => {
  mockApi(page)
  await entrar(page, 'coach@demo.gt')
  await page.goto('/colegio-demo/admin/dashboard')
  await expect(page.getByText('Asistencia registrada por coach')).toHaveCount(0)
})
