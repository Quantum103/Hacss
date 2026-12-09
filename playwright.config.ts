import { defineConfig, devices } from '@playwright/test'

const port = 4180
const origin = `http://127.0.0.1:${port}`
const browserServer = process.env.CAMPUSFLOW_E2E_DEV === '1' ? 'dev' : 'preview'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: process.env.CAMPUSFLOW_CROSS_BROWSER === '1' ? 1 : 2,
  reporter: 'list',
  timeout: 45_000,
  use: {
    baseURL: origin,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env.CAMPUSFLOW_BROWSER_CHANNEL || undefined },
    },
    ...(process.env.CAMPUSFLOW_CROSS_BROWSER === '1' ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ] : []),
  ],
  webServer: {
    command: `npm run ${browserServer} -- --port ${port} --bypass-lock`,
    url: origin,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
