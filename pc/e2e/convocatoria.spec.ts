import { expect, test, type Page } from '@playwright/test'
import { fechaHora } from './helpers'
import { mockApi } from './mockApi'

async function entrar(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

test('Crear partido: sin marcar = No convocado y se envía toda la plantilla', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10), '10:00')
  await page.getByLabel('Rival').fill('Liceo Norte')
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await page.getByRole('checkbox', { name: /Ana López/ }).check()
  await expect(page.getByRole('heading', { name: /Convocatoria · 1 de 2 · 1 no convocado/ })).toBeVisible()
  await expect(page.getByText(/Sin marcar = No convocado\. Al publicar se avisa .* también a los de los no convocados/)).toBeVisible()
  await page.getByRole('button', { name: 'Crear partido y publicar' }).click()
  await expect(page.getByRole('heading', { name: 'Sub-15 Masculino vs Liceo Norte' })).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))!
  expect(post.body.callups).toEqual([{ player_id: 15, status: 'called' }, { player_id: 18, status: 'not_called' }])

  await page.getByRole('tab', { name: 'Convocatoria' }).click()
  await expect(page.getByText('1 convocados · 1 no convocados')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Convocatoria de Luis Pérez' }).getByRole('button', { name: 'No convocado' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Reserva' })).toHaveCount(0)
})

test('Crear partido: «Convocar a todos» sí está en el formulario (no en la pestaña Convocatoria)', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10), '10:00')
  await page.getByLabel('Rival').fill('Liceo Norte')
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await page.getByRole('button', { name: 'Convocar a todos' }).click()
  await expect(page.getByRole('heading', { name: /Convocatoria · 2 de 2 · 0 no convocados/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Convocar a todos' })).toBeDisabled()
  await page.getByRole('button', { name: 'Crear partido y publicar' }).click()
  await expect(page.getByRole('heading', { name: 'Sub-15 Masculino vs Liceo Norte' })).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))!
  expect(post.body.callups).toEqual([{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }])
  await page.getByRole('tab', { name: 'Convocatoria' }).click()
  await expect(page.getByRole('button', { name: 'Convocar a todos' })).toHaveCount(0)
})

test('Convocatoria de un partido publicado: cambiar de lado es una rectificación y se avisa', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'not_called' }] }) })
    return (await r.json()).data.id as number
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=convocatoria`)
  await expect(page.getByText(/sus padres reciben una rectificación/)).toBeVisible()

  await page.getByRole('group', { name: 'Convocatoria de Ana López' }).getByRole('button', { name: 'No convocado' }).click()
  await page.getByRole('group', { name: 'Convocatoria de Luis Pérez' }).getByRole('button', { name: 'Convocado', exact: true }).click()
  await expect(page.getByText('Rectificación', { exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'Guarde la convocatoria' }).click()

  const dialog = page.getByRole('dialog', { name: '¿Enviar la rectificación?' })
  await expect(dialog.getByText(/Rectificación a los padres de Luis: ahora sí está convocado\(a\)/)).toBeVisible()
  await expect(dialog.getByText(/Rectificación a los padres de Ana: ya no está convocado\(a\)/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Guardar y avisar' }).click()
  await expect(page.getByText('Convocatoria guardada. Se avisó la rectificación a 2 padres.')).toBeVisible()
  const put = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/callups')).at(-1)!
  expect(put.headers['idempotency-key']).toBeTruthy()
  expect(put.body.players).toEqual([{ player_id: 15, status: 'not_called' }, { player_id: 18, status: 'called' }])

  // La asistencia lista solo a los convocados
  await page.getByRole('tab', { name: 'Asistencia' }).click()
  await expect(page.getByRole('group', { name: 'Asistencia de Luis Pérez' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Asistencia de Ana López' })).toHaveCount(0)
})

test('Convocatoria de un borrador: no avisa ni pide confirmar', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: false }) })
    return (await r.json()).data.id as number
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=convocatoria`)
  await expect(page.getByText('0 convocados · 2 no convocados')).toBeVisible()
  await page.getByRole('group', { name: 'Convocatoria de Ana López' }).getByRole('button', { name: 'Convocado', exact: true }).click()
  await page.getByRole('button', { name: 'Guarde la convocatoria' }).click()
  await expect(page.getByText('Convocatoria guardada. Se avisará al publicar el partido.')).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/callups')).at(-1)!.body.players).toEqual([{ player_id: 15, status: 'called' }, { player_id: 18, status: 'not_called' }])
})

test('Convocatoria: junto a «Confirmado» van los íconos de ida y regreso que eligió el padre', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const ev = (await r.json()).data.id as number
    await fetch(`/api/__test/respond/${ev}/15`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guardian_response: 'confirmed', transport_to: 'car', transport_from: 'other', transport_from_other: 'Con el tío' }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=convocatoria`)
  const ana = page.getByRole('group', { name: 'Respuesta del padre de Ana López' })
  await expect(page.getByText('Confirmado')).toBeVisible()
  await expect(ana.getByRole('button')).toHaveCount(2)
  await ana.getByRole('button', { name: 'Se seleccionó ida en carro' }).click()
  await expect(ana.getByRole('status')).toHaveText('Se seleccionó ida en carro')
  await ana.getByRole('button', { name: 'Regreso: Con el tío' }).click()
  await expect(ana.getByRole('status')).toHaveText('Regreso: Con el tío')
  // Sin respuesta de transporte no hay íconos
  await expect(page.getByRole('group', { name: 'Respuesta del padre de Luis Pérez' })).toHaveCount(0)
})
