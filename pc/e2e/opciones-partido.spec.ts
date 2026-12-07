import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function partido(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  const id = await page.evaluate(async () => {
    const d = new Date(Date.now() + 864e5).toISOString().slice(0, 10)
    const r = await fetch('/api/pc/orgs/colegio-demo/events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: 1, type: 'match', starts_at: `${d} 10:00`, opponent_name: 'Liceo Norte', publish: true,
        callups: [{ player_id: 15, status: 'called' }] }) })
    return (await r.json()).data.id as number
  })
  await page.goto(`/colegio-demo/eventos/${id}`)
  await expect(page.getByRole('heading', { name: /Liceo Norte/ })).toBeVisible()
}

/** Desliza el control con el teclado (RePág de 10 en 10) hasta el final. */
async function deslizar(page: Page) {
  const slider = page.getByRole('slider', { name: 'Deslice para confirmar' })
  await slider.focus()
  for (let i = 0; i < 10; i++) await page.keyboard.press('PageUp')
}

test('Opciones del partido: Editar y Cancelar actividad están en el menú de la derecha', async ({ page }) => {
  mockApi(page)
  await partido(page)
  // Convocatoria sin «Convocar a todos» ni «Ninguno convocado»
  await expect(page.getByRole('button', { name: 'Convocar a todos' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ninguno convocado' })).toHaveCount(0)
  // Fuera del menú ya no están
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cancelar actividad' })).toHaveCount(0)
  const opciones = page.getByRole('button', { name: 'Opciones del partido' })
  await opciones.click()
  const menu = page.getByRole('menu', { name: 'Opciones del partido' })
  await expect(menu.getByRole('menuitem')).toHaveText(['Editar', 'Cancelar actividad', 'Ganar por default', 'Perder por default'])
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await opciones.click()
  await menu.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(page.getByRole('heading', { name: /Editar/ })).toBeVisible()
})

test('Ganar por default: aviso y se confirma deslizando; publica 3–0', async ({ page }) => {
  const api = mockApi(page)
  await partido(page)
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await page.getByRole('menuitem', { name: 'Ganar por default' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ganar por default' })
  await expect(dialog.getByText('Se ganará por default. Confirme para continuar.')).toBeVisible()

  // Un toque al final del riel no confirma
  const slider = dialog.getByRole('slider', { name: 'Deslice para confirmar' })
  await slider.fill('100')
  await expect(slider).toHaveValue('0')
  expect(api.calls.some((c) => c.path.endsWith('/match-sheet'))).toBe(false)

  // Cancelar cierra sin publicar
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await page.getByRole('menuitem', { name: 'Ganar por default' }).click()
  await deslizar(page)
  await expect(dialog).toBeHidden()
  const sheet = api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!
  expect(sheet.body).toEqual({ score_us: 3, score_them: 0, publish: true, lineup: [], actions: [], shootout: null, forfeit: 'win' })
  await expect(page.getByRole('img', { name: 'Marcador 3 a 0, ganado por default' })).toBeVisible()
  await expect(page.getByText('Ganado por default')).toBeVisible()
  // La ficha es nula: solo el resultado (sin pasos bloqueados, sin jugadores ni botones)
  await page.getByRole('tab', { name: /Ficha del partido/ }).click()
  await expect(page.getByRole('heading', { name: 'Ficha nula' })).toBeVisible()
  await expect(page.getByText('En las estadísticas cuenta como 3–0.', { exact: false })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Jugadores' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Finalizar partido' })).toHaveCount(0)
  await expect(page.getByText(/Solo lectura: primero llene/)).toHaveCount(0)
  // Con resultado ya no hay menú de opciones
  await expect(page.getByRole('button', { name: 'Opciones del partido' })).toHaveCount(0)
})

test('Perder por default: publica 0–3', async ({ page }) => {
  const api = mockApi(page)
  await partido(page)
  await page.getByRole('button', { name: 'Opciones del partido' }).click()
  await page.getByRole('menuitem', { name: 'Perder por default' }).click()
  const dialog = page.getByRole('dialog', { name: 'Perder por default' })
  await expect(dialog.getByText('Se perderá por default. Confirme para continuar.')).toBeVisible()
  await deslizar(page)
  await expect(dialog).toBeHidden()
  const sheet = api.calls.filter((c) => c.path.endsWith('/match-sheet')).at(-1)!
  expect(sheet.body).toMatchObject({ score_us: 0, score_them: 3, publish: true, forfeit: 'loss' })
  await expect(page.getByText('Perdido por default')).toBeVisible()
})
