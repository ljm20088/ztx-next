import { defineConfig } from '@playwright/test'

const platformAuthCookie = process.env.ZTX_PLATFORM_AUTH_COOKIE

if (!platformAuthCookie) {
  throw new Error('ZTX_PLATFORM_AUTH_COOKIE is required for platform API acceptance tests')
}

export default defineConfig({
  testDir: '../../../',
  testMatch: ['**/PlatformOptionDictionaryApiE2eTest.spec.ts', '**/PlatformTenantApiE2eTest.spec.ts'],
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8080',
    extraHTTPHeaders: { cookie: platformAuthCookie },
    trace: 'retain-on-failure',
  },
})
