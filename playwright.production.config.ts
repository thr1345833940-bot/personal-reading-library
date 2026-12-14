import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Audit the real catalogue as well as the fixed fixtures used by interaction tests.
export default defineConfig({
  ...base,
  testDir: './tests/production-layout',
  workers: 4,
  timeout: 45_000,
  use: { ...base.use, baseURL: 'http://127.0.0.1:4182/personal-reading-library/' },
  webServer: {
    command: 'pnpm preview --port 4182 --strictPort --base /personal-reading-library/',
    url: 'http://127.0.0.1:4182/personal-reading-library/',
    reuseExistingServer: false,
  },
})
