import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/audiobook-e2e',
  timeout: 45_000,
  use: { baseURL: process.env.SHUYU_AUDIO_PREVIEW ?? 'http://127.0.0.1:4183/' },
  projects: [
    { name: 'desktop-chromium', use: devices['Desktop Chrome'] },
    { name: 'mobile-webkit', use: devices['iPhone 14'] },
    { name: 'mobile-chromium', use: devices['Pixel 7'] },
  ],
})
