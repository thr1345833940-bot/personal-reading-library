import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { offlineBuild } from './scripts/offline-build.ts'
import { stageAudiobookReleases } from './scripts/stage-audiobook-release.ts'

export default defineConfig(async ({ mode, command }) => {
  const fixtures = mode === 'fixtures'
  const generated = fixtures ? '.generated-fixtures' : '.generated'
  const publicDir = generated + '/public'
  const localDirectory = process.env.SHUYU_AUDIO_ARCHIVES
  const pages = process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REF === 'refs/heads/main'
  const includeAudio = command === 'build' && !fixtures && (pages || Boolean(localDirectory))
  if (includeAudio) await stageAudiobookReleases(publicDir, localDirectory)
  return {
    base: './',
    publicDir,
    define: includeAudio ? { 'import.meta.env.VITE_SHUYU_AUDIO_BASE': JSON.stringify('./audio/') } : {},
    build: { outDir: fixtures ? 'dist-fixtures' : 'dist' },
    resolve: { alias: { '@shuyu/catalog': fileURLToPath(new URL(generated + '/catalog.json', import.meta.url)) } },
    plugins: [react(), offlineBuild()],
  }
})
