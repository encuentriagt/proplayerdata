import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockApi } from './mockApi'

const version = `v${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}`

test('La versión de la plataforma se ve en el login y dentro de la PC', async ({ page }) => {
  mockApi(page)
  await page.goto('/colegio-demo/login')
  await expect(page.getByText(`· ${version}`)).toBeVisible()
  await page.getByLabel('Correo electrónico').fill('coach@demo.gt')
  await page.getByLabel('Contraseña', { exact: true }).fill('Secreta12345')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible()
  await expect(page.getByText(version, { exact: false }).filter({ visible: true }).first()).toBeVisible()
})
