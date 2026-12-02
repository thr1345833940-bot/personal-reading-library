import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { offlineBuild } from './scripts/offline-build.ts'

export default defineConfig(({ mode }) => {
  const fixtures = mode === 'fixtures'
  const generated = fixtures ? '.generated-fixtures' : '.generated'
  return {
    base: './',
    publicDir: generated + '/public',
    build: { outDir: fixtures ? 'dist-fixtures' : 'dist' },
    resolve: { alias: { '@shuyu/catalog': fileURLToPath(new URL(generated + '/catalog.json', import.meta.url)) } },
    plugins: [react(), offlineBuild()],
  }
})
