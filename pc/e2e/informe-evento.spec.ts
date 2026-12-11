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

test('Entreno: solo Convocatoria y «Ficha del entreno» (evaluación de los convocados), sin asistencia ni informe por entreno', async ({ page }) => {
  const api = mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await crear(page, 'training', false)
  await page.goto(`/colegio-demo/eventos/${id}`)
  await expect(page.getByRole('tab')).toHaveText([/Convocatoria/, /Ficha del entreno/])
  // El entreno pasado abre en la ficha; no hay informe por entreno (será semanal)
  await expect(page.getByRole('tab', { name: /Ficha del entreno/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: /Descargar informe/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Ficha del entreno' })).toBeVisible()
  await expect(page.getByText(/Marcador|Goles/)).toHaveCount(0)
  // Se evalúa a todos los convocados (sin asistencia); quien no vino se deja en blanco
  await expect(page.getByRole('group', { name: 'Evaluación del entreno de Ana López' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Evaluación del entreno de Luis Pérez' })).toBeVisible()
  const enviar = page.getByRole('button', { name: 'Guardar ficha' })
  await expect(enviar).toBeDisabled()
  const notas = { Técnico: '8', Táctico: '7', Físico: '9', Psicológico: '6', Socioafectivo: '10' }
  for (const [k, v] of Object.entries(notas)) await page.getByLabel(`${k} de Ana López`).selectOption(v)
  await expect(page.getByText('1 de 2 evaluados.')).toBeVisible()
  await enviar.click()
  // Sin confirmación ni aviso a los padres: solo se guarda
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Ficha guardada.', { exact: true })).toBeVisible()
  const put = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/player-ratings')).at(-1)!
  expect(put.body).toEqual({ ratings: [{ player_id: 15, technique: 8, tactics: 7, physical: 9, psychological: 6, socio_affective: 10 }] })
  // Ya guardada: «Guardar cambios» solo si cambia algo
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
  await page.getByLabel('Físico de Ana López').selectOption('8')
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled()
})

test('Entreno solo informativo: en la convocatoria no hay respuesta de los padres ni transporte', async ({ page }) => {
  mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await crear(page, 'training', false)
  await page.goto(`/colegio-demo/eventos/${id}?tab=convocatoria`)
  await expect(page.getByRole('group', { name: 'Convocatoria de Ana López' })).toBeVisible()
  await expect(page.getByText(/^(Pendiente|Confirmado|No asistirá)$/)).toHaveCount(0)
  await expect(page.getByText('Los entrenos son solo informativos: convocar no envía avisos ni pide respuesta a los padres.')).toBeVisible()
  // En partidos sí se ve la respuesta del padre
  const match = await crear(page, 'match', false)
  await page.goto(`/colegio-demo/eventos/${match}?tab=convocatoria`)
  await expect(page.getByText('Pendiente').first()).toBeVisible()
})

test('Ficha del entreno: si alguien dejó de estar convocado, se lista su nombre (422 player_not_called)', async ({ page }) => {
  mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await crear(page, 'training', false)
  await page.goto(`/colegio-demo/eventos/${id}`)
  await page.getByLabel('Técnico de Ana López').selectOption('7')
  // Mientras tanto, Ana deja de estar convocada (p. ej. desde otra sesión)
  await page.evaluate(async (id) => {
    await fetch(`/api/pc/orgs/colegio-demo/events/${id}/callups`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ players: [{ player_id: 18, status: 'called' }] }) })
  }, id)
  await page.getByRole('button', { name: 'Guardar ficha' }).click()
  await expect(page.getByText('Ya no están convocados: Ana López.', { exact: false })).toBeVisible()
})

test('Ficha del entreno activa siempre: se llena aunque el entreno no haya empezado (no hay reloj)', async ({ page }) => {
  const api = mockApi(page, 'coach')
  await entrar(page, 'coach@demo.gt')
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'training', starts_at: `${d} 16:00`, publish: true, callups: [{ player_id: 15, status: 'called' }] }) })
    return (await r.json()).data.id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=evaluacion`)
  await expect(page.getByText(/Se evalúa cuando empiece/)).toHaveCount(0)
  await page.getByLabel('Técnico de Ana López').selectOption('9')
  await page.getByRole('button', { name: 'Guardar ficha' }).click()
  await expect(page.getByText('Ficha guardada.', { exact: true })).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/player-ratings')).at(-1)!.body.ratings[0]).toMatchObject({ player_id: 15, technique: 9 })
})
