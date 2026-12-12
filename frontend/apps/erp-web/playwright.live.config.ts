import { defineConfig, devices } from '@playwright/test'

/** 需要真实 ZTX API 已在 localhost:8080 启动；前端由 Playwright 自动启动。 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'purchase-order-live.spec.ts',
  fullyParallel: false,
  timeout: 120_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
