import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Tarjetas en vivo: al marcar una tarjeta se puede avisar a los padres del jugador (v1.37)', async ({ page }) => {
  const api = mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 - 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const id = (await r.json()).data.id
    await fetch(`/api/pc/orgs/colegio-demo/events/${id}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: true }] }) })
    return id
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  await page.getByRole('region', { name: 'Reloj del partido' }).getByRole('button', { name: 'Iniciar partido' }).click()

  // Marcar y quitar: el aviso pendiente desaparece
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()
  const aviso = page.getByRole('group', { name: /^Tarjeta amarilla para Ana López \(min\. \d+\)$/ })
  await expect(aviso).toBeVisible()
  await page.getByRole('button', { name: 'Quitar Amarilla a Ana López' }).first().click()
  await expect(aviso).toHaveCount(0)

  // Marcar y notificar: solo a los padres de Ana
  await page.getByRole('button', { name: 'Agregar Amarilla a Ana López' }).first().click()
  await aviso.getByRole('button', { name: 'Notificar a sus padres' }).click()
  await expect(aviso.getByText('Se avisó a 2 padres.')).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/live-card')).at(-1)!
  expect(post.body).toMatchObject({ player_id: 15, card: 'yellow' })
  expect(typeof post.body.minute).toBe('number')
  expect(post.headers['idempotency-key']).toBeTruthy()
  await aviso.getByRole('button', { name: 'Cerrar' }).click()
  await expect(aviso).toHaveCount(0)

  // «No avisar» descarta sin enviar
  await page.getByRole('button', { name: 'Agregar Amarilla a Luis Pérez' }).first().click()
  await page.getByRole('group', { name: /Tarjeta amarilla para Luis Pérez/ }).getByRole('button', { name: 'No avisar' }).click()
  await expect(page.getByRole('group', { name: /Tarjeta amarilla para Luis Pérez/ })).toHaveCount(0)
  expect(api.calls.filter((c) => c.path.endsWith('/live-card')).length).toBe(1)
})
