import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'
import { elegirFecha, elegirHora, fechaHora } from './helpers'

/** Para publicar hace falta al menos un convocado (regla del dueño). */
async function convocar(page: Page, nombre = 'Ana López') {
  const btn = page.getByRole('button', { name: 'Convocar jugadores' })
  if (await btn.isVisible()) await btn.click()
  await page.getByRole('checkbox', { name: new RegExp(nombre) }).check()
}

async function entrar(page: Page, email = 'coach@demo.gt') {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}
// "Mañana" en hora de Guatemala (UTC−6), igual que la PC
const manana = () => new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)

test('Borrador: se guarda sin publicar, se ve gris con "No publicado", se edita y se publica', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Colegio Sur')
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await page.getByRole('checkbox', { name: /Ana López/ }).check()
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click()

  await expect(page.getByText('Borrador guardado. No se avisó a nadie')).toBeVisible()
  expect(api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))?.body).toMatchObject({ publish: false, callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'not_called' }] })
  // La ficha no se puede llenar en borrador
  await page.getByRole('tab', { name: 'Ficha' }).click()
  await expect(page.getByText('Publique el partido para poder llenar la ficha.')).toBeVisible()

  // En Partidos: tarjeta con "No publicado"
  await page.goto('/colegio-demo/partidos')
  await expect(page.getByText('No publicado')).toBeVisible()

  // Editar el borrador: conserva la convocatoria; agrega a Luis y guarda + publica
  await page.getByRole('link', { name: /Sub-15 Masculino vs Colegio Sur/ }).click()
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(page.getByRole('heading', { name: 'Editar borrador' })).toBeVisible()
  await page.getByRole('button', { name: 'Convocar jugadores' }).click()
  await expect(page.getByRole('checkbox', { name: /Ana López/ })).toBeChecked()
  await page.getByRole('checkbox', { name: /Luis Pérez/ }).check()
  await page.getByRole('button', { name: 'Guardar y publicar' }).click()
  await expect(page.getByText(/Partido publicado. Se avisó en la App a los padres de 2 convocados/)).toBeVisible()
  expect(api.calls.find((c) => c.method === 'PUT' && c.path.endsWith('/callups'))?.body.players).toHaveLength(2)
  const pub = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/publish'))!
  expect(pub.headers['idempotency-key']).toBeTruthy()
  await page.goto('/colegio-demo/partidos')
  await expect(page.getByText('No publicado')).toHaveCount(0)
})

test('Publicar un borrador desde el detalle', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Liceo Norte')
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click()
  // Sin convocados no se puede publicar
  await expect(page.getByRole('button', { name: 'Publicar', exact: true })).toBeDisabled()
  await expect(page.getByText('Para publicar falta: al menos un convocado.')).toBeVisible()
  await page.getByRole('tab', { name: 'Convocatoria' }).click()
  await page.getByRole('group', { name: 'Convocatoria de Ana López' }).getByRole('button', { name: 'Convocado', exact: true }).click()
  await page.getByRole('button', { name: 'Guarde la convocatoria' }).click()
  await expect(page.getByText(/Convocatoria guardada/)).toBeVisible()
  await page.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(page.getByText('¿Publicar este partido?')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Publicar' }).click()
  await expect(page.getByText('Es un borrador: los padres no lo ven')).toHaveCount(0)
  expect(api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/publish'))).toBe(true)
})

test('Tarjetas sin menú ⋮; un partido publicado se cancela antes de borrarlo (admin)', async ({ page }) => {
  const api = mockApi(page, 'org_admin')
  await entrar(page, 'admin@demo.gt')
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Instituto Este')
  await convocar(page)
  await page.getByRole('button', { name: 'Crear partido y publicar' }).click()
  await page.goto('/colegio-demo/partidos')
  await expect(page.getByRole('button', { name: /Opciones de/ })).toHaveCount(0)

  await page.getByRole('link', { name: /Sub-15 Masculino vs Instituto Este/ }).click()
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await expect(page.getByRole('menuitem', { name: 'Editar' })).toBeVisible()
  // Publicado: no se borra directo; primero se cancela (avisa a los padres)
  await expect(page.getByRole('menuitem', { name: 'Borrar' })).toHaveCount(0)
  await expect(page.getByText('Para borrarlo, primero cancélelo (se avisará a los padres).')).toBeVisible()
  await page.getByRole('menuitem', { name: 'Cancelar partido' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sí, cancelar' }).click()
  expect(api.calls.find((c) => c.method === 'PATCH' && /\/events\/\d+$/.test(c.path))?.body).toEqual({ status: 'cancelled' })
  // Cancelado: ya se puede borrar
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByText('Ya se avisó a los padres que se canceló.')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('heading', { name: 'Calendario' })).toBeVisible()
  expect(api.calls.some((c) => c.method === 'DELETE' && /\/events\/\d+$/.test(c.path))).toBe(true)
})

test('Posiciones: el coach agrega, renombra, ordena y no puede borrar una en uso', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/equipos')
  await page.getByRole('link', { name: 'Posiciones' }).click()
  await expect(page.getByRole('heading', { name: 'Posiciones' })).toBeVisible()
  await expect(page.getByText('Portero')).toBeVisible()

  await page.getByLabel('Nueva posición').fill('Volante')
  await page.getByRole('button', { name: 'Agregar' }).click()
  await expect(page.getByText('Volante')).toBeVisible()
  expect(api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/sports/1/positions'))?.body).toEqual({ name: 'Volante' })

  await page.getByRole('button', { name: 'Renombrar Volante' }).click()
  await page.getByLabel('Nuevo nombre de Volante').fill('Volante mixto')
  await page.getByRole('button', { name: 'Guardar nombre' }).click()
  await expect(page.getByText('Volante mixto')).toBeVisible()

  await page.getByRole('button', { name: 'Subir Volante mixto' }).click()
  await expect.poll(() => api.calls.filter((c) => c.method === 'PATCH' && /\/positions\/\d+$/.test(c.path)).length).toBeGreaterThanOrEqual(3)

  // Delantero la usa un jugador: la API responde position_in_use
  await page.getByRole('button', { name: 'Borrar Delantero' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByText(/La usan 1 jugador/)).toBeVisible()
  await expect(page.getByText('Delantero').first()).toBeVisible()
})

test('Un partido guardado (publicado o borrador) aparece en Partidos, no solo en Inicio', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  for (const [rival, boton] of [['Colegio Sur', 'Crear partido y publicar'], ['Liceo Norte', 'Guardar borrador']] as const) {
    await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
    await fechaHora(page, manana(), '10:00')
    await page.getByLabel('Rival').fill(rival)
    if (boton === 'Crear partido y publicar') await convocar(page)
    await page.getByRole('button', { name: boton, exact: true }).click()
    await expect(page.getByRole('heading', { name: `Sub-15 Masculino vs ${rival}` })).toBeVisible()
  }
  await page.goto('/colegio-demo')
  await expect(page.getByText('Sub-15 Masculino vs Colegio Sur')).toBeVisible()
  await page.goto('/colegio-demo/partidos')
  // La API rechaza rangos de más de 120 días: la lista debe pedir un rango válido y mostrar ambos
  await expect(page.getByText('El rango máximo es de 120 días.')).toHaveCount(0)
  await expect(page.getByText('Sub-15 Masculino vs Colegio Sur')).toBeVisible()
  await expect(page.getByText('Sub-15 Masculino vs Liceo Norte')).toBeVisible()
  // Anteriores también con rangos válidos, incluso al cargar más
  await page.getByRole('tab', { name: 'Anteriores' }).click()
  await page.getByRole('button', { name: 'Ver más antiguos' }).click()
  await expect(page.getByText('El rango máximo es de 120 días.')).toHaveCount(0)
})

test('Asistencia: A · NA · L · NJ · LT; al elegir queda un solo botón con el nombre y al tocarlo se quita', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Colegio Sur')
  await convocar(page)
  await convocar(page, 'Luis Pérez')
  await page.getByRole('button', { name: 'Crear partido y publicar' }).click()
  await page.getByRole('tab', { name: 'Asistencia' }).click()

  const ana = page.getByRole('group', { name: 'Asistencia de Ana López' })
  await expect(ana.getByRole('button')).toHaveText(['A', 'NA', 'L', 'NJ', 'LT'])

  // Elegir Asiste: queda un solo botón "Asiste"
  await ana.getByRole('button', { name: 'Asiste', exact: true }).click()
  await expect(ana.getByRole('button')).toHaveText(['Asiste'])
  await expect(page.getByText('1 Asiste')).toBeVisible()
  // Tocarlo de nuevo: se quita y vuelven los 4
  await ana.getByRole('button', { name: /Asiste \(tocar para quitar\)/ }).click()
  await expect(ana.getByRole('button')).toHaveText(['A', 'NA', 'L', 'NJ', 'LT'])
  await expect(page.getByText('0 Asiste')).toBeVisible()

  await ana.getByRole('button', { name: 'Lesión' }).click()
  await expect(ana.getByRole('button')).toHaveText(['Lesión'])
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'No justificado' }).click()
  await expect(page.getByText('1 Lesión')).toBeVisible()
  await expect(page.getByText('1 No justificado')).toBeVisible()
  // Confirmación antes de enviar: cancelar no envía nada
  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await expect(page.getByText('¿Enviar la asistencia?')).toBeVisible()
  await expect(page.getByText(/aviso a la App de los padres o encargados de cada jugador marcado \(2 jugadores\)/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  expect(api.calls.some((c) => c.method === 'PUT' && c.path.endsWith('/attendance'))).toBe(false)
  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText(/^Asistencia guardada y publicada\. Se avisó a los padres\./)).toBeVisible()
  expect(api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/attendance')).at(-1)?.body.records).toEqual([
    { player_id: 15, status: 'injured' }, { player_id: 18, status: 'absent' },
  ])

  // Quitar una marca ya guardada: en partidos no se puede guardar con un convocado sin asistencia
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: /No justificado \(tocar para quitar\)/ }).click()
  await expect(page.getByRole('button', { name: 'Enviar rectificación' })).toBeDisabled()
  await expect(page.getByText('Se habilita cuando todos los convocados tengan asistencia y quien llegó tenga Titular o Suplente.')).toBeVisible()
  // Cambiarla sí: ya se avisó, el botón pasa a «Enviar rectificación» y solo se avisa a quien cambió
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'No asiste', exact: true }).click()
  await page.getByRole('button', { name: 'Enviar rectificación' }).click()
  await expect(page.getByRole('dialog', { name: '¿Enviar la rectificación?' }).getByText(/Solo se avisará a los padres de quien cambió: Luis/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('Rectificación enviada solo a los padres de Luis.')).toBeVisible()
  expect(api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/attendance')).at(-1)?.body.records).toEqual([
    { player_id: 15, status: 'injured' }, { player_id: 18, status: 'excused' },
  ])
})

test('El coach no borra partidos ni entrenos: solo los cancela', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Colegio Oeste')
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click()
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await expect(page.getByRole('menuitem', { name: 'Cancelar partido' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Borrar' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Cancelar partido' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sí, cancelar' }).click()
  await expect(page.getByRole('button', { name: 'Opciones del partido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Borrar' })).toHaveCount(0)
  await expect(page.getByText('Para borrarlo, primero cancél')).toHaveCount(0)
})

test('Un borrador se borra directo (nadie lo ha visto; admin)', async ({ page }) => {
  const api = mockApi(page, 'org_admin')
  await entrar(page, 'admin@demo.gt')
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Colegio Sur')
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click()
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await expect(page.getByText('Para borrarlo, primero cancél')).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Borrar' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('heading', { name: 'Calendario' })).toBeVisible()
  expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false)
  expect(api.calls.some((c) => c.method === 'DELETE' && /\/events\/\d+$/.test(c.path))).toBe(true)
})

test('Nuevo entreno: sin hora de fin; fecha con calendario propio y hora', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await expect(page.getByLabel('Hora de fin (opcional)')).toHaveCount(0)
  await expect(page.getByText('Las horas son de Guatemala.')).toHaveCount(0)
  await expect(page.getByLabel('Fecha', { exact: true })).toContainText('Elija la fecha')
  await page.getByLabel('Fecha', { exact: true }).click()
  await page.getByRole('dialog', { name: /Elegir fecha/ }).getByRole('button', { name: 'Mañana' }).click()
  await elegirHora(page, 'Hora', '15:30')
  await expect(page.getByLabel('Hora', { exact: true })).toHaveText('3:30 p. m.')
  // Hace falta al menos un convocado para crear el entreno
  await expect(page.getByRole('button', { name: 'Crear entreno' })).toBeDisabled()
  await expect(page.getByText('Para crear el entreno falta: al menos un convocado.')).toBeVisible()
  await convocar(page)
  await expect(page.getByText('Para crear el entreno falta')).toHaveCount(0)
  await page.getByRole('button', { name: 'Crear entreno' }).click()
  // Confirmación con el aviso que recibirán los padres (sin nombres de jugadores)
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText('¿Crear el entreno y avisar?')).toBeVisible()
  await expect(dlg.getByText(/Se programó un entreno de Sub-15 Masculino: .*, 3:30 p\. m\. Revise el calendario\./)).toBeVisible()
  await expect(dlg.getByText(/Ana López/)).toHaveCount(0)
  await dlg.getByRole('button', { name: 'Crear y avisar' }).click()
  await expect(page.getByRole('heading', { name: 'Entrenamiento' })).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))!
  expect(post.body.starts_at).toBe(`${manana()} 15:30`)
  expect(post.body.notify).toBe(true)
  expect(post.body).not.toHaveProperty('ends_at')
  expect(post.body).toMatchObject({ type: 'training', publish: true, callups: [{ player_id: 15, status: 'called' }] })
})

test('Entreno recurrente: lunes y miércoles por 1 mes, con vista previa', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await fechaHora(page, '2027-12-01', '15:30') // miércoles (fecha futura fija: la serie debe empezar hoy o después)
  await page.getByLabel('Lugar').fill('Gimnasio')
  await page.getByRole('checkbox', { name: 'Se repite' }).check()
  // Al repetirse pide fecha de inicio y fecha final; por defecto, el día de la fecha elegida (miércoles) y sin fecha final
  await expect(page.getByLabel('Fecha de inicio', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Fecha final', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'miércoles' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Elija la fecha final.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Crear entrenos' })).toBeDisabled()
  await page.getByRole('button', { name: '1 mes' }).click()
  await expect(page.getByRole('button', { name: '1 mes' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /Fin de temporada/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'lunes' }).click()
  // 1 dic → 1 ene: mié 1, 8, 15, 22, 29 y lun 6, 13, 20, 27 = 9
  await expect(page.getByText(/Se crearán 9 entrenos, cada lunes y miércoles, del Miércoles 1 de diciembre al Miércoles 29 de diciembre/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver fechas' }).click()
  await expect(page.getByText(/mié 1 dic · lun 6 dic/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Crear 9 entrenos' })).toBeDisabled()
  await convocar(page)
  await convocar(page, 'Luis Pérez')
  await expect(page.getByText('Los convocados aplican a todos los entrenos de la serie.')).toBeVisible()
  await page.getByRole('button', { name: 'Crear 9 entrenos' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText('Se enviará un solo aviso por toda la serie a la App de los padres o encargados de los 2 convocados (es solo informativo: no piden respuesta)')).toBeVisible()
  await expect(dlg.getByText('«Se programaron 9 entrenos de Sub-15 Masculino: lunes y miércoles, 3:30 p. m., del 1 de diciembre al 29 de diciembre. Revise el calendario.»')).toBeVisible()
  // Cancelar no crea nada
  await dlg.getByRole('button', { name: 'Cancelar' }).click()
  expect(api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/events/series'))).toBe(false)
  await page.getByRole('button', { name: 'Crear 9 entrenos' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Crear 9 y avisar' }).click()
  await expect(page.getByText('Se crearon 9 entrenos.')).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events/series'))!
  expect(post.body).toMatchObject({ team_id: 1, type: 'training', from: '2027-12-01', until: '2028-01-01', weekdays: [1, 3], time: '15:30', location: 'Gimnasio', notify: true,
    callups: [{ player_id: 15, status: 'called' }, { player_id: 18, status: 'called' }] })
  expect(post.headers['idempotency-key']).toBeTruthy()
})

test('Entreno recurrente: la fecha final se elige en el calendario y no puede ser antes del inicio', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await fechaHora(page, '2027-12-01', '15:30') // miércoles
  await page.getByRole('checkbox', { name: 'Se repite' }).check()
  await convocar(page)
  await elegirFecha(page, 'Fecha final', '2027-11-24')
  await expect(page.getByText('La fecha final debe ser igual o posterior a la fecha de inicio.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Crear .*entrenos?$/ })).toBeDisabled()
  await elegirFecha(page, 'Fecha final', '2027-12-15')
  // mié 1, 8 y 15 de diciembre
  await expect(page.getByText(/Se crearán 3 entrenos, cada miércoles, del Miércoles 1 de diciembre al Miércoles 15 de diciembre/)).toBeVisible()
  await page.getByRole('button', { name: 'Crear 3 entrenos' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Crear 3 y avisar' }).click()
  await expect(page.getByText('Se crearon 3 entrenos.')).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events/series'))!
  expect(post.body).toMatchObject({ from: '2027-12-01', until: '2027-12-15', weekdays: [3] })
})

test('Entreno recurrente: sin días no se puede crear', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  await fechaHora(page, '2027-12-01', '15:30')
  await page.getByRole('checkbox', { name: 'Se repite' }).check()
  await page.getByRole('button', { name: 'miércoles' }).click()
  await expect(page.getByText('Elija al menos un día.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Crear .*entrenos$/ })).toBeDisabled()
})
test('Reloj de hora: primero la hora, luego pasa solo a minutos; Cancelar no cambia nada', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await page.getByLabel('Hora', { exact: true }).click()
  const reloj = page.getByRole('dialog', { name: /Elegir hora/ })
  await expect(reloj.getByText('Elija la hora')).toBeVisible()
  await expect(reloj.getByRole('button', { name: 'Aceptar' })).toBeDisabled()
  await reloj.getByRole('button', { name: '7 horas', exact: true }).click()
  await expect(reloj.getByText('Elija los minutos')).toBeVisible()
  await reloj.getByRole('button', { name: '45 minutos', exact: true }).click()
  await reloj.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByLabel('Hora', { exact: true })).toHaveText('Elija la hora')
  await elegirHora(page, 'Hora', '07:45')
  await expect(page.getByLabel('Hora', { exact: true })).toHaveText('7:45 a. m.')
})

test('Guardar borrador: basta equipo y fecha; la hora queda "por definir"', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  const borrador = page.getByRole('button', { name: 'Guardar borrador', exact: true })
  await expect(borrador).toBeDisabled()
  await expect(page.getByText('Para guardar el borrador falta: fecha.')).toBeVisible()
  await page.getByLabel('Fecha', { exact: true }).click()
  await page.getByRole('dialog', { name: /Elegir fecha/ }).getByRole('button', { name: 'Mañana' }).click()
  await expect(borrador).toBeEnabled()
  await expect(page.getByText('Para guardar el borrador falta')).toHaveCount(0)
  await expect(page.getByText('Para publicar falta: hora, rival y al menos un convocado.')).toBeVisible()
  await borrador.click()
  await expect(page.getByText('Borrador guardado. No se avisó a nadie')).toBeVisible()
  const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/events'))!
  expect(post.body).toMatchObject({ team_id: 1, publish: false, starts_at: manana(), time_pending: true })
  expect(post.body).not.toHaveProperty('callups')
  await expect(page.getByText(/· Hora por definir/)).toBeVisible()
  await expect(page.getByText('Para publicar falta: hora, rival, al menos un convocado.')).toBeVisible()

  // En Partidos: la tarjeta dice "Hora por definir"
  await page.goto('/colegio-demo/partidos')
  await expect(page.getByText('Hora por definir')).toBeVisible()

  // Al editar, la hora sigue vacía y se puede poner
  await page.getByRole('link', { name: /Sub-15 Masculino · Partido/ }).click()
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(page.getByLabel('Hora', { exact: true })).toHaveText('Elija la hora')
  await elegirHora(page, 'Hora', '16:00')
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click()
  const patch = api.calls.filter((c) => c.method === 'PATCH').at(-1)!
  expect(patch.body).toMatchObject({ starts_at: `${manana()} 16:00`, time_pending: false })
})

test('Entreno recurrente: la serie debe empezar hoy o después (regla de la API)', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=training')
  const ayer = new Date(Date.now() - 6 * 3600e3 - 864e5).toISOString().slice(0, 10)
  await fechaHora(page, ayer, '15:30')
  await convocar(page)
  await page.getByRole('checkbox', { name: 'Se repite' }).check()
  await expect(page.getByText('La serie debe empezar hoy o después.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Crear .*entrenos$/ })).toBeDisabled()
})

test('Asistencia: Llegó tarde (LT) se guarda como late y se cuenta aparte', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/eventos/nuevo?tipo=match')
  await fechaHora(page, manana(), '10:00')
  await page.getByLabel('Rival').fill('Colegio Sur')
  await convocar(page)
  await convocar(page, 'Luis Pérez')
  await page.getByRole('button', { name: 'Crear partido y publicar' }).click()
  await page.getByRole('tab', { name: 'Asistencia' }).click()

  const ana = page.getByRole('group', { name: 'Asistencia de Ana López' })
  await ana.getByRole('button', { name: 'Llegó tarde', exact: true }).click()
  await expect(ana.getByRole('button')).toHaveText(['Llegó tarde'])
  await page.getByRole('group', { name: 'Asistencia de Luis Pérez' }).getByRole('button', { name: 'Asiste', exact: true }).click()
  await expect(page.getByText('1 Llegó tarde')).toBeVisible()
  await expect(page.getByText('1 Asiste')).toBeVisible()
  await expect(page.getByText('LT = llegó tarde')).toBeVisible()
  // Quien llegó necesita Titular o Suplente antes de guardar
  await expect(page.getByRole('button', { name: 'Guardar y publicar asistencia' })).toBeDisabled()
  await page.getByRole('group', { name: 'Titular o suplente: Ana López' }).getByRole('button', { name: 'Suplente' }).click()
  await page.getByRole('group', { name: 'Titular o suplente: Luis Pérez' }).getByRole('button', { name: 'Titular' }).click()

  await page.getByRole('button', { name: 'Guardar y publicar asistencia' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText(/^Asistencia guardada y publicada\. Se avisó a los padres/)).toBeVisible()
  expect(api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/attendance')).at(-1)?.body.records).toEqual([
    { player_id: 15, status: 'late', is_starter: false }, { player_id: 18, status: 'present', is_starter: true },
  ])

  // Al volver a entrar, el registro guardado sigue como Llegó tarde
  await page.reload()
  await page.getByRole('tab', { name: 'Asistencia' }).click()
  await expect(page.getByRole('group', { name: 'Asistencia de Ana López' }).getByRole('button')).toHaveText(['Llegó tarde'])
})

test('El coach cancela un entreno desde «Opciones del entreno»', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'training', starts_at: `${d} 16:00`, publish: true, callups: [{ player_id: 15, status: 'called' }] }) })
    return (await r.json()).data.id
  })
  await page.goto(`/colegio-demo/eventos/${id}`)
  await page.getByRole('button', { name: 'Opciones del entreno' }).click()
  await page.getByRole('menuitem', { name: 'Cancelar entreno' }).click()
  const dlg = page.getByRole('dialog', { name: '¿Cancelar este entreno?' })
  await expect(dlg.getByText('Se avisará a los padres de los jugadores convocados.')).toBeVisible()
  await dlg.getByRole('button', { name: 'Sí, cancelar' }).click()
  await expect(page.getByText('Cancelado').first()).toBeVisible()
  expect(api.calls.find((c) => c.method === 'PATCH' && c.path.endsWith(`/events/${id}`))?.body).toEqual({ status: 'cancelled' })
})

test('Serie de entrenos: cancelar solo uno, de aquí en adelante o toda la serie (un solo aviso)', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  // Serie: 4 miércoles desde el 1 de diciembre de 2027
  const ids: number[] = await page.evaluate(async () => {
    const base = '/api/pc/orgs/colegio-demo/events'
    await fetch(`${base}/series`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'training', from: '2027-12-01', until: '2027-12-22', weekdays: [3], time: '16:00', callups: [{ player_id: 15, status: 'called' }] }) })
    const list = await (await fetch(`${base}?from=2027-12-01&to=2027-12-31&type=training`)).json()
    return list.data.map((e: { id: number }) => e.id).sort((a: number, b: number) => a - b)
  })
  expect(ids).toHaveLength(4)
  const abrirCancelar = async (id: number) => {
    await page.goto(`/colegio-demo/eventos/${id}`)
    await page.getByRole('button', { name: 'Opciones del entreno' }).click()
    await page.getByRole('menuitem', { name: 'Cancelar entreno' }).click()
    return page.getByRole('dialog', { name: '¿Cancelar este entreno?' })
  }

  // Solo este: PATCH como siempre
  let dlg = await abrirCancelar(ids[0])
  await expect(dlg.getByRole('radio', { name: 'Solo este entreno' })).toBeChecked()
  await dlg.getByRole('button', { name: 'Sí, cancelar' }).click()
  await expect(page.getByText('Cancelado').first()).toBeVisible()
  expect(api.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ status: 'cancelled' })

  // De aquí en adelante (desde el 3.º): cancela el 3.º y el 4.º
  dlg = await abrirCancelar(ids[2])
  await dlg.getByRole('radio', { name: 'Este y los siguientes de la serie' }).check()
  await expect(dlg.getByText('Los padres de los convocados recibirán un solo aviso por todos los entrenos cancelados.')).toBeVisible()
  await dlg.getByRole('button', { name: 'Sí, cancelar' }).click()
  await expect(page.getByText('Se cancelaron 2 entrenos de la serie. Los padres recibieron un solo aviso.')).toBeVisible()
  const post = api.calls.filter((c) => c.method === 'POST' && /\/events\/series\/\d+\/cancel$/.test(c.path)).at(-1)!
  expect(post.body).toEqual({ from_event_id: ids[2] })

  // Toda la serie: queda solo el 2.º
  dlg = await abrirCancelar(ids[1])
  await dlg.getByRole('radio', { name: 'Toda la serie (los que faltan)' }).check()
  await dlg.getByRole('button', { name: 'Sí, cancelar' }).click()
  await expect(page.getByText('Se canceló 1 entreno de la serie. Los padres recibieron un solo aviso.')).toBeVisible()
  expect(api.calls.filter((c) => /\/cancel$/.test(c.path)).at(-1)!.body).toEqual({})
})
