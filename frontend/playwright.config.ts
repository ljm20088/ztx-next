import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: { command: 'pnpm dev', url: 'http://127.0.0.1:5173', reuseExistingServer: process.env.ZTX_REUSE_SERVER === 'true' || !process.env.CI, timeout: 30_000 }
})
