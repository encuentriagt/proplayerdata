import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mockApi'

async function entrar(page: Page) {
  await page.goto('/colegio-demo/login')
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
}

/** «Cerrar sesión»: en escritorio está en el menú lateral; en el celular, dentro del menú. */
async function cerrarSesion(page: Page) {
  const boton = page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true })
  if (!(await boton.count())) await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first().click()
}

/** Confirmación: «¿Cerrar sesión?» */
async function confirmar(page: Page) {
  const d = page.getByRole('dialog')
  await expect(d).toContainText('¿Cerrar sesión?')
  await d.getByRole('button', { name: 'Cerrar sesión' }).click()
}

test('Cerrar sesión: vuelve al login y ya no deja entrar a otras páginas', async ({ page }) => {
  const api = mockApi(page)
  await entrar(page)
  await page.goto('/colegio-demo/partidos')
  await expect(page.getByRole('heading', { name: 'Partidos' })).toBeVisible()

  // Primero pide confirmación: «Cancelar» no cierra la sesión
  await cerrarSesion(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('heading', { name: 'Partidos' })).toBeVisible()
  expect(api.calls.some((c) => c.path === 'auth/logout')).toBe(false)

  await cerrarSesion(page)
  await confirmar(page)
  await expect(page).toHaveURL(/\/colegio-demo\/login$/)
  await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
  await expect.poll(() => api.calls.some((c) => c.path === 'auth/logout')).toBe(true)
  expect(await page.evaluate(() => sessionStorage.getItem('ppd.pc.token') ?? localStorage.getItem('ppd.pc.token'))).toBeNull()

  // Ya no puede entrar a otras páginas: lo regresa al login
  await page.goto('/colegio-demo/equipos')
  await expect(page).toHaveURL(/\/colegio-demo\/login$/)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
})

test('Sesión vencida: si la API responde 401, saca al login', async ({ page }) => {
  mockApi(page)
  await entrar(page)
  // La sesión se venció o se abrió en otro lado: la API responde 401 a todo lo de la PC
  await page.route((u) => u.pathname.startsWith('/api/pc/') || u.pathname === '/api/auth/me', (route) => route.fulfill({
    status: 401, contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'unauthenticated', message: 'Su sesión no es válida o expiró. Ingrese de nuevo.' } }),
  }))
  // Al pedir algo (o si una consulta en segundo plano recibe el 401 antes) debe salir al login
  await page.getByRole('navigation', { name: 'Accesos rápidos' }).getByRole('link', { name: 'Partidos' }).click({ timeout: 3000 }).catch(() => {})
  await expect(page).toHaveURL(/\/colegio-demo\/login$/)
  await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
})
