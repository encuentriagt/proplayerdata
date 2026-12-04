/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }

// En desarrollo la API no acepta CORS desde localhost: el proxy reenvía /api a producción.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Versión de la PC (package.json): se muestra en todas las pantallas; se sube en cada PR.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    proxy: {
      '/api': { target: 'https://api.ppdguate.com', changeOrigin: true, secure: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
