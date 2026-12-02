import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

async function crear(page: Page, type: 'match' | 'training', publish = true) {
  return page.evaluate(async ([type, publish]) => {
    const d = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type, starts_at: `${d} 10:00`, opponent_name: type === 'match' ? 'Liceo Norte' : null, publish,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    return (await r.json()).data.id as number
  }, [type, publish] as const)
}

const guardar = async (page: Page) => {
  await page.getByRole('button', { name: /^(Guardar y publicar asistencia|Enviar rectificación)$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText(/^(Asistencia guardada y publicada|Rectificación enviada)/)).toBeVisible()
}

test('Asistencia: Titular o Suplente a quien llegó; al guardar se avisa junto con la asistencia', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const id = await crear(page, 'match')
  await page.goto(`/colegio-demo/eventos/${id}?tab=asistencia`)

  const ana = page.getByRole('group', { name: 'Titular o suplente: Ana López' })
  const luis = page.getByRole('group', { name: 'Titular o suplente: Luis Pérez' })
  await expect(ana).toHaveCount(0) // sin asistencia no se marca titular
  await page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'Llegó tarde', exact: true }).click()
  await ana.getByRole('button', { name: 'Titular' }).click()
  await luis.getByRole('button', { name: 'Suplente' }).click()
  await expect(page.getByText(/1 titulares · 1 suplentes/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Alineación' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Avisar alineación' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await expect(page.getByRole('dialog').getByText(/con su asistencia y si va de titular o suplente/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('Asistencia guardada y publicada. Se avisó a los padres su asistencia y si va de titular o suplente.')).toBeVisible()
  const put = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/attendance')).at(-1)!
  expect(put.body.records).toEqual(expect.arrayContaining([
    { player_id: 15, status: 'present', is_starter: true },
    { player_id: 18, status: 'late', is_starter: false },
  ]))
  // El aviso de titular/suplente sale con el mismo guardado
  await expect.poll(() => api.calls.filter((c) => c.path.endsWith('/lineup-notify')).length).toBe(1)
  expect(api.calls.filter((c) => c.path.endsWith('/lineup-notify')).at(-1)!.headers['idempotency-key']).toBeTruthy()

  // Luis pasa a titular: solo él queda por avisar
  await luis.getByRole('button', { name: 'Titular' }).click()
  await expect(page.getByText('Sin guardar')).toBeVisible()
  await page.getByRole('button', { name: 'Enviar rectificación' }).click()
  await expect(page.getByRole('dialog').getByText('Luis (Llegó tarde · Titular)')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('Rectificación enviada solo a los padres de Luis.')).toBeVisible()
  await expect.poll(() => api.calls.filter((c) => c.path.endsWith('/lineup-notify')).length).toBe(2)

  // Si Ana pasa a «No asiste», ya no se marca titular y no se envía is_starter
  await page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button', { name: /Asiste \(tocar para quitar\)/ }).click()
  await page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button', { name: 'No asiste', exact: true }).click()
  await expect(ana).toHaveCount(0)
  await guardar(page)
  const last = api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/attendance')).at(-1)!
  expect(last.body.records).toEqual(expect.arrayContaining([{ player_id: 15, status: 'excused' }]))

  // La ficha se llena con Titular desde la asistencia
  await page.getByRole('tab', { name: 'Ficha del partido' }).click()
  await expect(page.getByRole('heading', { name: 'Jugadores' })).toBeVisible()
  const luisSheet = page.getByRole('group', { name: 'Titular o suplente: Luis Pérez' }).filter({ visible: true })
  if (await luisSheet.count()) await expect(luisSheet.getByRole('button', { pressed: true })).toHaveText(/^Tit/)
  else await expect(page.locator('button[aria-expanded]', { hasText: 'Luis Pérez' })).toContainText('Titular')
})

test('Asistencia: en borrador no se avisa la alineación y en entrenos no hay titulares', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const draft = await crear(page, 'match', false)
  await page.goto(`/colegio-demo/eventos/${draft}?tab=asistencia`)
  await page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await page.getByRole('group', { name: 'Titular o suplente: Ana López' }).getByRole('button', { name: 'Titular' }).click()
  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await expect(page.getByText(/^Asistencia guardada\. Los padres la verán/)).toBeVisible()
  expect(api.calls.some((c) => c.path.endsWith('/lineup-notify'))).toBe(false)

  const training = await crear(page, 'training')
  await page.goto(`/colegio-demo/eventos/${training}?tab=asistencia`)
  await page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Titular o suplente: Ana López' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Alineación' })).toHaveCount(0)
})
