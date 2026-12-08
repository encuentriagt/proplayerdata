import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page, email: string) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

/** Crea una actividad de ayer con Ana (asiste) y Luis (lesión) convocados; en el partido, ficha con 2 goles de Ana. */
async function crear(page: Page, type: 'match' | 'training', ficha: boolean) {
  return page.evaluate(async ({ type, ficha }) => {
    const base = '/api/pc/orgs/colegio-demo/events'
    const j = (method: string, url: string, body: object) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
    const d = new Date(Date.now() - 6 * 3600e3 - 864e5).toISOString().slice(0, 10)
    const id = (await j('POST', base, { team_id: 1, type, starts_at: `${d} 10:00`, opponent_name: type === 'match' ? 'Liceo Uno' : undefined, publish: true,
      callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] })).data.id
    await j('PUT', `${base}/${id}/attendance`, { records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'injured', note: 'Esguince de tobillo' }] })
    if (ficha) await j('PUT', `${base}/${id}/match-sheet`, { score_us: 2, score_them: 1, publish: true,
      lineup: [{ player_id: 15, is_starter: true, sport_position_id: 3, jersey_number: 9, minutes_played: 80 }],
      actions: [{ stat_code: 'goal', player_id: 15, value: 1 }, { stat_code: 'goal', player_id: 15, value: 1 }], shootout: null })
    return id as number
  }, { type, ficha })
}

async function descargar(page: Page) {
  await page.evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed++ } })
  await page.getByRole('button', { name: /Descargar informe/ }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  return page.getByTestId('informe-evento')
}

for (const [rol, email] of [['coach', 'coach@demo.gt'], ['org_admin', 'admin@demo.gt'], ['director', 'director@demo.gt']] as const) {
  test(`Informe del partido (${rol}): asistencia de todos, estadísticas y minutos; solo con el resultado publicado`, async ({ page }) => {
    mockApi(page, rol)
    await entrar(page, email)
    const sin = await crear(page, 'match', false)
    await page.goto(`/colegio-demo/eventos/${sin}`)
    await expect(page.getByRole('heading', { name: /Liceo Uno/ })).toBeVisible()
    // Antes de finalizar el partido el botón se ve, pero deshabilitado
    await expect(page.getByRole('button', { name: 'Descargar informe del partido' })).toBeDisabled()
    await expect(page.getByText('Disponible al finalizar el partido.')).toBeVisible()

    const id = await crear(page, 'match', true)
    await page.goto(`/colegio-demo/eventos/${id}`)
    await expect(page.getByRole('button', { name: 'Descargar informe del partido' })).toBeVisible()
    const pdf = await descargar(page)
    await expect(page).toHaveTitle(/^Reporte_Sub-15MasculinoVSLiceoUno_\d{4}-\d{2}-\d{2}$/)
    await expect(pdf).toContainText('Informe del partido')
    const ana = pdf.locator('tr', { hasText: 'Ana López' })
    await expect(ana).toContainText('Asiste')
    await expect(ana).toContainText('Titular')
    await expect(pdf.locator('th', { hasText: /^Min jugados$/ })).toHaveCount(1)
    await expect(ana).toContainText('80')
    await expect(ana.locator('td.c-s').first()).toHaveText('2')
    await expect(pdf.locator('tr', { hasText: 'Luis Pérez' })).toContainText('Lesión')
    await expect(pdf).toContainText('Convocados que no asistieron')
    // Sin la fila de indicadores (Convocados / Asistieron / Jugaron / Gol)
    await expect(pdf.locator('.rp-kpi')).toHaveCount(0)
  })
}

test('Informe del entreno: solo asistencia, con la nota', async ({ page }) => {
  mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await crear(page, 'training', false)
  await page.goto(`/colegio-demo/eventos/${id}`)
  const pdf = await descargar(page)
  await expect(page).toHaveTitle(/^Reporte_Sub-15Masculino_Entreno_\d{4}-\d{2}-\d{2}$/)
  await expect(pdf).toContainText('Informe del entreno')
  await expect(pdf.locator('tr', { hasText: 'Luis Pérez' })).toContainText('Esguince de tobillo')
  await expect(pdf.locator('th', { hasText: /^Min jugados$/ })).toHaveCount(0)
})

test('Entreno: paso 3 «Evaluación» (sin marcador) a quien asistió, y sale en el informe', async ({ page }) => {
  const api = mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await crear(page, 'training', false)
  await page.goto(`/colegio-demo/eventos/${id}`)
  // Con la asistencia lista, el entreno pasado abre en Evaluación
  await expect(page.getByRole('tab', { name: /Evaluación/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Evaluación del entreno' })).toBeVisible()
  await expect(page.getByText(/Marcador|Goles/)).toHaveCount(0)
  // Solo Ana (asistió); Luis (lesión) no se evalúa
  await expect(page.getByRole('group', { name: 'Evaluación del entreno de Ana López' })).toBeVisible()
  await expect(page.getByRole('group', { name: /Evaluación del entreno de Luis/ })).toHaveCount(0)
  const enviar = page.getByRole('button', { name: 'Guardar y enviar evaluación' })
  await expect(enviar).toBeDisabled()
  const notas = { Técnico: '8', Táctico: '7', Físico: '9', Psicológico: '6', Socioafectivo: '10' }
  for (const [k, v] of Object.entries(notas)) await page.getByLabel(`${k} de Ana López`).selectOption(v)
  await expect(page.getByText('1 de 1 evaluados.')).toBeVisible()
  await enviar.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('Evaluación guardada. Sus padres ya la pueden ver en la App.')).toBeVisible()
  const put = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/player-ratings')).at(-1)!
  expect(put.body).toEqual({ ratings: [{ player_id: 15, technique: 8, tactics: 7, physical: 9, psychological: 6, socio_affective: 10 }] })
  // Ya enviada: «Enviar corrección» solo si cambia algo
  await expect(page.getByRole('button', { name: 'Enviar corrección' })).toBeDisabled()
  await page.getByLabel('Físico de Ana López').selectOption('8')
  await expect(page.getByRole('button', { name: 'Enviar corrección' })).toBeEnabled()

  const pdf = await descargar(page)
  const tabla = pdf.getByTestId('informe-evaluacion')
  await expect(pdf).toContainText('Evaluación del coach')
  const ana = tabla.locator('tr', { hasText: 'Ana López' })
  await expect(ana.locator('td.c-s')).toHaveText(['8', '7', '9', '6', '10', '8'])
  await expect(tabla.locator('tr', { hasText: 'Luis Pérez' })).toHaveCount(0)
})
