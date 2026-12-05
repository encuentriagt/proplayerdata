import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

async function crearPartido(page: Page, publish = true) {
  return page.evaluate(async (pub) => {
    const d = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: pub,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const id = (await r.json()).data.id as number
    // Paso 2 (asistencia) antes de la ficha
    await fetch(`/api/pc/orgs/colegio-demo/events/${id}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: false }] }) })
    return id
  }, publish)
}

test('Marcador en vivo: «Notificar» avisa el gol con el goleador y muestra la hora', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const id = await crearPartido(page)
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)

  const notificar = page.getByRole('button', { name: 'Notificar' })
  // Antes de iniciar el partido no se notifica, aunque haya un gol marcado
  await expect(notificar).toBeDisabled()
  await expect(page.getByText('«Notificar» se habilita al iniciar el partido.')).toBeVisible()
  // ni se cambia el marcador
  await expect(page.getByRole('button', { name: 'Agregar Gol a Ana López' }).first()).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Sumar a Liceo Norte' })).toBeDisabled()
  await page.getByRole('region', { name: 'Reloj del partido' }).getByRole('button', { name: 'Iniciar partido' }).click()
  await expect(notificar).toBeDisabled()
  await expect(page.getByText('Use «Notificar» cuando haya un gol')).toBeVisible()
  // El marcador del rival no se escribe: solo − y +
  await expect(page.getByRole('spinbutton')).toHaveCount(0)

  // Gol de Ana → se anuncia con su nombre
  await page.getByRole('button', { name: 'Agregar Gol a Ana López' }).first().click()
  await expect(page.getByText(/¡Gol de Ana!/)).toBeVisible()
  await notificar.click()
  await expect(page.getByText(/Notificado a las 16:05 · 1 – 0/)).toBeVisible()
  await expect(notificar).toBeDisabled()
  let live = api.calls.filter((c) => c.path.endsWith('/live-score')).at(-1)!
  expect(live.headers['idempotency-key']).toBeTruthy()
  expect(live.body).toEqual({ score_us: 1, score_them: 0, side: 'us', scorer_player_id: 15 })

  // Gol del rival → side them, sin goleador
  await page.getByRole('button', { name: 'Sumar a Liceo Norte' }).click()
  await expect(page.getByText(/Gol de Liceo Norte\./)).toBeVisible()
  await notificar.click()
  await expect(page.getByText(/Notificado a las 16:05 · 1 – 1/)).toBeVisible()
  live = api.calls.filter((c) => c.path.endsWith('/live-score')).at(-1)!
  expect(live.body).toEqual({ score_us: 1, score_them: 1, side: 'them' })

  // Con el resultado final publicado ya no hay «Notificar» («Fin del partido» detiene el reloj y abre la publicación)
  await page.getByRole('region', { name: 'Reloj del partido' }).getByRole('button', { name: 'Fin del partido' }).click()
  await page.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  await expect(notificar).toHaveCount(0)
})

test('Marcador en vivo: un partido en borrador no tiene «Notificar»', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  const id = await crearPartido(page, false)
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  await expect(page.getByText('Publique el partido para poder llenar la ficha.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Notificar' })).toHaveCount(0)
})

const pdf = (name: string, size = 2000) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n' + 'x'.repeat(size)) })

test('Reportes PDF: subir al jugador, verlo en la lista y borrarlo', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/jugadores/15')
  await page.getByRole('tab', { name: 'Reportes' }).click()
  await expect(page).toHaveURL(/tab=reportes/)
  await expect(page.getByText('Aún no hay reportes.')).toBeVisible()

  await page.getByRole('button', { name: 'Subir reporte' }).click()
  const dialog = page.getByRole('dialog')
  const subir = dialog.getByRole('button', { name: 'Subir reporte' })
  await expect(subir).toBeDisabled()

  // Rechaza lo que no es PDF y lo que pasa de 10 MB
  await dialog.getByLabel('Elegir PDF').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('png') })
  await expect(dialog.getByText('El archivo debe ser un PDF.')).toBeVisible()
  await dialog.getByLabel('Elegir PDF').setInputFiles(pdf('grande.pdf', 10 * 1024 * 1024 + 10))
  await expect(dialog.getByText(/el máximo es 10 MB/)).toBeVisible()

  await dialog.getByLabel('Elegir PDF').setInputFiles(pdf('Semana 48.pdf'))
  await expect(dialog.getByLabel('Título')).toHaveValue('Semana 48')
  await expect(dialog.getByLabel('Equipo')).toHaveValue('1')
  await dialog.getByLabel('Desde').fill('2026-11-23')
  await dialog.getByLabel('Hasta').fill('2026-11-29')
  await subir.click()
  await expect(page.getByText('Reporte subido. Se avisó a los padres en la App.')).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/players/15/reports')).at(-1)!
  expect(post.headers['idempotency-key']).toBeTruthy()
  expect(post.headers['content-type']).toMatch(/^multipart\/form-data/)
  expect(post.body).toMatchObject({ type: 'weekly', title: 'Semana 48', period_start: '2026-11-23', period_end: '2026-11-29', team_id: '1' })

  const fila = page.getByRole('listitem').filter({ hasText: 'Semana 48' })
  await expect(fila).toContainText('Semanal')
  await expect(fila).toContainText('23 de nov 2026 – 29 de nov 2026')
  await expect(fila.getByRole('link', { name: 'Ver Semana 48' })).toHaveAttribute('href', /archivos\.ppdguate\.com/)

  await fila.getByRole('button', { name: 'Borrar Semana 48' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByText('Aún no hay reportes.')).toBeVisible()
  expect(api.calls.some((c) => c.method === 'DELETE' && /\/reports\/\d+$/.test(c.path))).toBe(true)
})

test('Reportes PDF: subir al equipo lo envía a cada jugador activo', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/equipos/1')
  await page.getByRole('button', { name: 'Subir reporte' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/El mismo PDF se guarda en la ficha de cada jugador activo/)).toBeVisible()
  await dialog.getByLabel('Elegir PDF').setInputFiles(pdf('Temporada.pdf'))
  await dialog.getByLabel('Tipo de reporte').selectOption('season')
  await dialog.getByLabel('Desde').fill('2026-01-15')
  await dialog.getByLabel('Hasta').fill('2026-11-15')
  await dialog.getByRole('button', { name: 'Subir reporte' }).click()
  await expect(page.getByText('Reporte enviado a 2 jugadores. Se avisó a sus padres en la App.')).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/teams/1/reports')).at(-1)!
  expect(post.body).toMatchObject({ type: 'season', title: 'Temporada', period_start: '2026-01-15', period_end: '2026-11-15' })
  expect(post.body.team_id).toBeUndefined()

  // Le aparece a cada jugador
  await page.goto('/colegio-demo/jugadores/18?tab=reportes')
  await expect(page.getByRole('listitem').filter({ hasText: 'Temporada' })).toContainText('De temporada')
})
