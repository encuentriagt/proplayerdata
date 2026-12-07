import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Pasos 1-2-3: sin convocatoria la asistencia se ve pero no se edita, y se avisa que llene el paso anterior', async ({ page }) => {
  mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  // Borrador de partido sin convocados
  const id = await page.evaluate(async () => {
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: '2027-12-01 10:00', opponent_name: 'Liceo Sur', publish: false }) })
    return (await r.json()).data.id as number
  })
  await page.goto(`/colegio-demo/eventos/${id}`)
  await expect(page.getByRole('tab', { name: 'Paso 1: Convocatoria' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Paso 2: Asistencia (bloqueado)' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Paso 3: Ficha del partido (bloqueado)' })).toBeVisible()

  // Paso 2: se abre, sale el aviso; «Solo ver» deja verlo sin editar
  await page.getByRole('tab', { name: /Paso 2/ }).click()
  const aviso = page.getByRole('dialog')
  await expect(aviso).toContainText('Primero llene el paso 1: Convocatoria')
  await aviso.getByRole('button', { name: 'Solo ver' }).click()
  await expect(page.getByText('Solo lectura: primero llene el paso 1 (Convocatoria).')).toBeVisible()
  await expect(page.getByTestId('paso-contenido')).toHaveAttribute('inert', '')
  // Tocar el contenido vuelve a avisar; «Ir a Convocatoria» lleva al paso 1
  await page.getByRole('button', { name: 'Paso bloqueado: primero llene Convocatoria' }).click()
  await aviso.getByRole('button', { name: 'Ir a Convocatoria' }).click()
  await expect(page.getByRole('tab', { name: 'Paso 1: Convocatoria' })).toHaveAttribute('aria-selected', 'true')

  // Al guardar la convocatoria, el paso 2 se desbloquea y el 1 queda listo
  await page.getByRole('group', { name: 'Convocatoria de Ana López' }).getByRole('button', { name: 'Convocado', exact: true }).click()
  await page.getByRole('button', { name: 'Guarde la convocatoria' }).click()
  await expect(page.getByRole('tab', { name: 'Paso 1: Convocatoria (listo)' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Paso 2: Asistencia' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Paso 3: Ficha del partido (bloqueado)' })).toBeVisible()
  // Informe: se ve, pero deshabilitado hasta que finalice el partido (en borrador no aparece)
  await expect(page.getByRole('button', { name: /Descargar informe/ })).toHaveCount(0)
})

test('Asistencia: avisa a quién le falta Titular o Suplente; al guardarlo se desbloquea la ficha', async ({ page }) => {
  mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const base = '/api/pc/orgs/colegio-demo/events'
    const d = new Date(Date.now() - 6 * 3600e3 - 864e5).toISOString().slice(0, 10)
    const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Sur', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const ev = (await r.json()).data.id as number
    // Ana titular; Luis llegó tarde sin Titular/Suplente
    await fetch(`${base}/${ev}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'late' }] }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=asistencia`)
  await expect(page.getByRole('tab', { name: 'Paso 3: Ficha del partido (bloqueado)' })).toBeVisible()
  await expect(page.getByText(/falta elegir Titular o Suplente de quien llegó/)).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Para guardar la asistencia' })).not.toContainText('Luis Pérez')

  await page.getByRole('group', { name: 'Titular o suplente: Luis Pérez' }).getByRole('button', { name: 'Suplente' }).click()
  await expect(page.getByText(/elegir Titular o Suplente de quien llegó/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Enviar rectificación' }).click()
  await page.getByRole('dialog').getByRole('button').last().click()
  await expect(page.getByRole('tab', { name: 'Paso 2: Asistencia (listo)' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Paso 3: Ficha del partido' })).toBeVisible()
})
