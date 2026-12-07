import { expect, test } from '@playwright/test'
import { mockApi } from './mockApi'

test('Cambios: «Sale» con los titulares, «Entra» con el resto y minutos calculados solos', async ({ page }) => {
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
    const ev = (await r.json()).data.id
    // Titular / Suplente se marca en Asistencia (la ficha ya no lo edita): Ana titular, Luis suplente
    await fetch(`/api/pc/orgs/colegio-demo/events/${ev}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: false }] }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  await expect(page.getByRole('heading', { name: 'Jugadores' })).toBeVisible()
  // La ficha ya no tiene Titular / Suplente
  await expect(page.getByRole('group', { name: /Titular o suplente/ })).toHaveCount(0)

  // Antes de concluir, la lista de jugadores muestra solo los que están en la cancha (titulares)
  await expect(page.getByRole('checkbox', { name: 'Ana López jugó' }).first()).toBeAttached()
  await expect(page.getByRole('checkbox', { name: 'Luis Pérez jugó' })).toHaveCount(0)
  await expect(page.getByText('1 en la cancha')).toBeVisible()
  // «Ver todos» muestra al resto por si hay que corregir algo
  await page.getByRole('button', { name: 'Ver todos (2)' }).click()
  await expect(page.getByRole('checkbox', { name: 'Luis Pérez jugó' }).first()).toBeAttached()
  await page.getByRole('button', { name: 'Ver solo en la cancha' }).click()
  await expect(page.getByRole('checkbox', { name: 'Luis Pérez jugó' })).toHaveCount(0)

  const cambios = page.getByRole('region', { name: /Cambios/ })
  // Sin campo de duración: se usa la reglamentaria (2×40 = 80)
  await expect(cambios.getByLabel('Duración del partido (min)')).toHaveCount(0)
  // Antes de iniciar el partido no se pueden registrar cambios ni finalizarlo
  await expect(cambios.getByRole('button', { name: 'Agregar cambio' })).toBeDisabled()
  await expect(cambios.getByText('Inicie el partido (botón «Iniciar partido» del reloj) para registrar cambios.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toBeDisabled()
  await page.getByRole('region', { name: 'Reloj del partido' }).getByRole('button', { name: 'Iniciar partido' }).click()
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toBeEnabled()
  // El reloj va por el minuto 10 (el inicio guardado en la API fue hace 9 min): el cambio toma ese minuto
  await page.evaluate(async (ev) => {
    await fetch(`/api/__test/clock/${ev}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periods: [{ period: 1, started_at: new Date(Date.now() - 9 * 60_000 - 5_000).toISOString(), paused_at: null }] }) })
  }, id)
  await page.reload()
  await cambios.getByRole('button', { name: 'Agregar cambio' }).click()

  // Sale primero (solo titulares en la cancha) y Entra después (el resto)
  const labels = await cambios.locator('li .label').allTextContents()
  expect(labels.slice(0, 2)).toEqual(['Sale', 'Entra'])
  const sale = cambios.getByLabel('Sale')
  const entra = cambios.getByLabel('Entra')
  await expect(sale.locator('option')).toHaveText(['—', '#9 Ana López'])
  await expect(entra.locator('option')).toHaveText(['—', '#1 Luis Pérez'])
  await sale.selectOption({ label: '#9 Ana López' })
  await entra.selectOption({ label: '#1 Luis Pérez' })

  // «Minutos jugados» no sale hasta que haya un cambio guardado (o termine el partido)
  const minutos = page.getByRole('region', { name: 'Minutos jugados' })
  await expect(minutos).toHaveCount(0)
  await expect(cambios.getByText('Los cambios sin guardar no cuentan')).toBeVisible()
  await cambios.getByRole('button', { name: 'Guardar cambio' }).click()
  await expect(cambios.getByRole('listitem', { name: "Cambio 1: sale #9 Ana López, entra #1 Luis Pérez, minuto 10" })).toBeVisible()
  // Con el cambio guardado: entra Luis a la lista y desaparece Ana
  await expect(page.getByRole('checkbox', { name: 'Luis Pérez jugó' }).first()).toBeAttached()
  await expect(page.getByRole('checkbox', { name: 'Ana López jugó' })).toHaveCount(0)
  // En vivo (v1.26): se registra en la API y se avisa a los padres de quien entra y de quien sale
  await expect(cambios.getByText("Cambio guardado. Se avisó a los padres de Luis (entró al 10') y de Ana (salió · jugó 10 minutos).")).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/substitutions')).at(-1)!
  expect(post.body).toEqual({ out_player_id: 15, in_player_id: 18, minute: 10 })
  expect(post.headers['idempotency-key']).toBeTruthy()

  // «Quitar» lo borra en la API (sin aviso) y se vuelve a registrar
  await cambios.getByRole('button', { name: 'Quitar cambio 1' }).click()
  await expect.poll(() => api.calls.filter((c) => c.method === 'DELETE' && /\/substitutions\/\d+$/.test(c.path)).length).toBe(1)
  await expect(cambios.getByText('Sin cambios registrados.')).toBeVisible()
  await cambios.getByRole('button', { name: 'Agregar cambio' }).click()
  await cambios.getByRole('combobox', { name: 'Sale', exact: true }).selectOption({ label: '#9 Ana López' })
  await cambios.getByRole('combobox', { name: 'Entra', exact: true }).selectOption({ label: '#1 Luis Pérez' })
  await cambios.getByRole('button', { name: 'Guardar cambio' }).click()
  await expect(cambios.getByRole('listitem', { name: "Cambio 1: sale #9 Ana López, entra #1 Luis Pérez, minuto 10" })).toBeVisible()
  await expect(cambios.getByRole('combobox', { name: 'Sale', exact: true })).toHaveCount(0)

  // Durante el partido solo sale quien salió (con sus minutos)
  await expect(minutos.getByLabel('Ana López: 10 minutos')).toBeVisible()
  await expect(minutos.getByText("Titular, salió al 10'")).toBeVisible()
  await expect(minutos.getByText('Luis Pérez')).toHaveCount(0)

  // El cronómetro marca 30:10 al finalizar: la duración es 30' (no la reglamentaria de 80')
  await page.evaluate(async (ev) => {
    await fetch(`/api/__test/clock/${ev}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periods: [{ period: 1, started_at: new Date(Date.now() - 30 * 60_000 - 10_000).toISOString(), paused_at: null }] }) })
  }, id)
  await page.reload()
  await page.getByRole('button', { name: 'Finalizar partido' }).click()
  await expect(page.getByRole('dialog').getByText(/Quien sigue en la cancha suma hasta el minuto 30\./)).toBeVisible()
  await page.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  // Al terminar, todos con sus minutos y la lista de jugadores completa
  await expect(page.getByRole('checkbox', { name: 'Ana López jugó' }).first()).toBeAttached()
  await expect(page.getByRole('checkbox', { name: 'Luis Pérez jugó' }).first()).toBeAttached()
  await expect(minutos.getByText("Entró al 10', hasta el final")).toBeVisible()
  await expect(minutos.getByLabel('Luis Pérez: 20 minutos')).toBeVisible()
  const sheet = api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!
  expect(sheet.body.lineup).toEqual(expect.arrayContaining([
    expect.objectContaining({ player_id: 15, is_starter: true, minutes_played: 10 }),
    expect.objectContaining({ player_id: 18, is_starter: false, minutes_played: 20 }),
  ]))
  expect(sheet.body.actions).toEqual(expect.arrayContaining([{ type: 'sub_in', player_id: 18, related_player_id: 15, minute: 10 }]))
  expect(JSON.stringify(sheet.body)).not.toContain('minutes_manual')
})

test('Cronómetro: Iniciar, Pausa, Reanudar y Fin del partido; el minuto de los cambios se llena solo', async ({ page }) => {
  await page.clock.install() // hora actual: el reloj de la API (simulada) anota la hora real
  const api = mockApi(page)
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: '2026-11-30 10:00', opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] }) })
    const ev = (await r.json()).data.id
    await fetch(`/api/pc/orgs/colegio-demo/events/${ev}/attendance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ player_id: 15, status: 'present', is_starter: true }, { player_id: 18, status: 'present', is_starter: false }] }) })
    return ev
  })
  await page.goto(`/colegio-demo/eventos/${id}?tab=ficha`)
  const reloj = page.getByRole('region', { name: 'Reloj del partido' })
  await reloj.getByRole('button', { name: 'Iniciar partido' }).click()
  // Iniciado: «Iniciar partido» sigue a la vista pero deshabilitado; el reloj no trae «Fin del partido» (está abajo, en rojo)
  await expect(reloj.getByRole('button', { name: 'Iniciar partido' })).toBeDisabled()
  await expect(reloj.getByRole('button', { name: 'Fin del partido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toHaveClass(/btn-danger/)
  const crono = reloj.getByRole('timer')
  await expect(crono).toHaveText('00:00')
  await expect(reloj.getByText(/tiempo ·/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Reiniciar reloj' })).toBeVisible()

  // 24 min después: cronómetro 24:00 y el cambio trae el minuto 25 (el inicio guardado en la API fue hace 24 min)
  await page.evaluate(async (ev) => {
    await fetch(`/api/__test/clock/${ev}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periods: [{ period: 1, started_at: new Date(Date.now() - 24 * 60_000).toISOString(), paused_at: null }] }) })
  }, id)
  await page.reload()
  await expect(crono).toHaveText('24:00')
  const cambios = page.getByRole('region', { name: /Cambios/ })
  // Con reloj no hay duración ni minuto para escribir: el minuto sale del reloj
  await expect(cambios.getByLabel('Duración del partido (min)')).toHaveCount(0)
  await cambios.getByRole('button', { name: 'Agregar cambio' }).click()
  await expect(cambios.getByRole('spinbutton', { name: 'Minuto' })).toHaveCount(0)
  await expect(cambios.getByLabel('Minuto 25 (del reloj)')).toBeVisible()
  await cambios.getByRole('combobox', { name: 'Sale', exact: true }).selectOption({ label: '#9 Ana López' })
  await cambios.getByRole('combobox', { name: 'Entra', exact: true }).selectOption({ label: '#1 Luis Pérez' })
  await cambios.getByRole('button', { name: 'Guardar cambio' }).click()
  await expect(cambios.getByRole('listitem', { name: 'Cambio 1: sale #9 Ana López, entra #1 Luis Pérez, minuto 25' })).toBeVisible()
  expect(api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/substitutions')).at(-1)!.body).toEqual({ out_player_id: 15, in_player_id: 18, minute: 25 })

  // Pausa (medio tiempo): el cronómetro se detiene
  await cambios.getByRole('button', { name: 'Quitar' }).click()
  await reloj.getByRole('button', { name: 'Pausa' }).click()
  await expect(reloj.getByText('En pausa')).toBeVisible()
  const pausa = api.calls.filter((c) => c.path.endsWith('/kickoff')).at(-1)!
  expect(pausa.body).toEqual({ period: 1, pause: true })
  await page.clock.fastForward('10:00')
  await expect(crono).toHaveText(/^24:0[0-9]$/) // en pausa no avanza (unos segundos de margen: el servidor simulado usa la hora real)
  // La pausa está en la API: al volver a entrar (u otro dispositivo) sigue en pausa
  await page.reload()
  await expect(reloj.getByText('En pausa')).toBeVisible()
  await expect(crono).toHaveText(/^24:0[0-9]$/)

  // Reanudar: sigue desde el 2.º tiempo (40:00 en un partido de 2×40)
  await page.clock.setSystemTime(Date.now()) // vuelve a la hora real (la del simulador)
  await reloj.getByRole('button', { name: 'Reanudar' }).click()
  await expect(crono).toHaveText('40:00')
  await expect(reloj.getByRole('button', { name: 'Pausa' })).toHaveCount(0) // último tiempo

  // «Finalizar partido» (abajo): confirma y publica
  await page.getByRole('button', { name: 'Finalizar partido' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Finalizar el partido y publicar el resultado?' })
  // El reloj marca 40:00 (no 80:00): la duración es la del cronómetro
  await expect(dialog.getByText(/Quien sigue en la cancha suma hasta el minuto 40\./)).toBeVisible()
  await dialog.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('Resultado publicado. Se avisó a los padres.')).toBeVisible()
  expect(api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!.body.publish).toBe(true)
  await expect(page.getByRole('region', { name: 'Reloj del partido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toHaveCount(0)
})
