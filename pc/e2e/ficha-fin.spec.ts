import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Ficha: «Guardar borrador» y «Publicar resultado» deshabilitados hasta terminar el partido y detener el reloj', async ({ page }) => {
  const api = mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  // Partido que empieza ahora (hora de Guatemala), con convocatoria y asistencia
  const id = await page.evaluate(async () => {
    const gt = new Date(Date.now() - 6 * 3600e3).toISOString()
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${gt.slice(0, 10)} ${gt.slice(11, 16)}`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const ev = (await r.json()).data.id
    await fetch(`/api/pc/orgs/colegio-demo/events/${ev}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: false }] }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  const borrador = page.getByRole('button', { name: 'Guardar borrador' })
  const publicar = page.getByRole('button', { name: 'Publicar resultado' })
  await expect(borrador).toBeDisabled()
  await expect(publicar).toBeDisabled()
  await expect(page.getByText('Se habilitan cuando termine el partido.')).toBeVisible()

  // Con el reloj en marcha siguen deshabilitados
  const reloj = page.getByRole('region', { name: 'Reloj del partido' })
  await reloj.getByRole('button', { name: 'Iniciar partido' }).click()
  await expect(page.getByText('Se habilitan al terminar el partido: toque «Fin del partido» para detener el reloj.')).toBeVisible()
  await expect(publicar).toBeDisabled()

  // «Fin del partido» detiene el reloj y abre la publicación; al cancelar, ya se puede guardar o publicar
  await reloj.getByRole('button', { name: 'Fin del partido' }).click()
  await expect.poll(() => api.calls.filter((c) => c.path.endsWith('/kickoff')).at(-1)?.body).toEqual({ period: 1, pause: true })
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(reloj.getByText('En pausa')).toBeVisible()
  await expect(borrador).toBeEnabled()
  await expect(publicar).toBeEnabled()
})
