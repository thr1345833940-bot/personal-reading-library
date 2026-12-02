import { defineConfig, devices } from '@playwright/test'

const path = '/personal-reading-library/'
const port = 4181

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 35_000,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}${path}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 920 } } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 14'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'tablet-webkit', use: { ...devices['iPad Mini'] } },
  ],
  webServer: {
    command: `pnpm build:fixtures && pnpm exec vite preview --mode fixtures --host 127.0.0.1 --port ${port} --strictPort --base ${path}`,
    url: `http://127.0.0.1:${port}${path}`,
    reuseExistingServer: false,
  },
})
