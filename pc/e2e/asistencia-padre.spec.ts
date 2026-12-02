import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Asistencia: íconos de la confirmación del padre y de cómo llega y se va (solo informativo)', async ({ page }) => {
  mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const ev = (await r.json()).data.id
    // Ana: el padre confirmó; llega en bus y regresa con la abuela («Otro»). Luis: sin confirmar.
    await fetch(`/api/__test/respond/${ev}/15`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guardian_response: 'confirmed', transport_to: 'bus', transport_to_other: null, transport_from: 'other', transport_from_other: 'Con la abuela' }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=asistencia`)

  // Solo íconos: confirmación, ida (bus) y regreso («Otro»: exclamación). Al tocarlos aparece el mensaje.
  const ana = page.getByRole('group', { name: 'Respuesta del padre de Ana López' })
  await expect(ana.getByRole('button')).toHaveCount(3)
  await ana.getByRole('button', { name: 'Se seleccionó ida en bus' }).click()
  await expect(ana.getByRole('status')).toHaveText('Se seleccionó ida en bus')
  await ana.getByRole('button', { name: 'Regreso: Con la abuela' }).click()
  await expect(ana.getByRole('status')).toHaveText('Regreso: Con la abuela')
  await page.keyboard.press('Escape')
  await expect(ana.getByRole('status')).toHaveCount(0)
  await ana.getByRole('button', { name: 'El padre confirmó que asiste' }).click()
  await expect(ana.getByRole('status')).toHaveText('El padre confirmó que asiste')
  await expect(page.getByRole('group', { name: 'Respuesta del padre de Luis Pérez' }).getByRole('button', { name: 'El padre no ha confirmado' })).toBeVisible()
  await expect(page.getByText('Lo responde el padre en la App; es solo informativo.')).toBeVisible()

  // Es informativo: aunque el padre no confirmó, el coach marca que Luis llegó
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await expect(page.getByRole('button', { name: 'El padre no ha confirmado' })).toBeVisible()
})
