import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

test('Evaluación del coach: radar 0–100 por deporte y se guarda', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/jugadores/15')
  await page.getByRole('tab', { name: 'Evaluación' }).click()
  await expect(page).toHaveURL(/tab=evaluacion/)
  await expect(page.getByText('Aún sin guardar')).toBeVisible()
  await expect(page.getByRole('img', { name: /Radar de Ana: Actitud 50, Velocidad 50, Técnica 50, Físico 50, Táctica 50/ })).toBeVisible()

  await page.getByRole('spinbutton', { name: 'Velocidad (número)' }).fill('85')
  await page.getByRole('slider', { name: 'Técnica' }).fill('70')
  await expect(page.getByRole('img', { name: /Velocidad 85, Técnica 70/ })).toBeVisible()
  await page.getByRole('button', { name: 'Guardar evaluación' }).click()
  await expect(page.getByText('Evaluación guardada.')).toBeVisible()
  const put = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/players/15/evaluation')).at(-1)!
  expect(put.headers['idempotency-key']).toBeTruthy()
  expect(put.body).toEqual({ sport_id: 1, attributes: { attitude: 50, speed: 85, technique: 70, physical: 50, tactics: 50 } })
  await expect(page.getByText(/^Actualizada el /)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guardar evaluación' })).toBeDisabled()

  // Al volver a entrar sigue guardada
  await page.reload()
  await expect(page.getByRole('img', { name: /Velocidad 85, Técnica 70/ })).toBeVisible()
})

test('Lesión: aviso urgente aun en borrador y «Padre enterado» con la hora', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  // Entreno en borrador con dos convocados
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'training', starts_at: `${d} 16:00`, publish: false,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    return (await r.json()).data.id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=asistencia`)
  const ana = page.getByRole('group', { name: 'Asistencia de Ana López' })

  // Sin lesión, el borrador se guarda directo (sin confirmar)
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await expect(page.getByText(/^Asistencia guardada\./)).toBeVisible()

  // Con lesión: confirma el aviso urgente aunque sea borrador
  await ana.getByRole('button', { name: 'Lesión', exact: true }).click()
  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/los padres de Ana recibirán un aviso urgente ahora mismo, aunque la actividad siga en borrador/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('Se envió el aviso urgente de lesión a los padres de Ana.')).toBeVisible()
  await expect(page.getByText('Aviso de lesión enviado · esperando «Enterado»')).toBeVisible()

  // El padre toca «Enterado» en la App
  await page.evaluate(async (eid) => { await fetch(`/api/__test/ack/${eid}/15`, { method: 'POST' }) }, id)
  await page.reload()
  await expect(page.getByText(/Padre enterado · 28 de nov\.?, 15:42/)).toBeVisible()
  await expect(page.getByText('esperando «Enterado»')).toHaveCount(0)
})
