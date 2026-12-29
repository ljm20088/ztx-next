import { defineConfig, devices } from '@playwright/test'

/** 需要 CI 已执行 demoDataSeed，并保持真实 ZTX API 在 localhost:8080 可用。 */
const tenantAuthCookie = process.env.ZTX_TENANT_AUTH_COOKIE

export default defineConfig({
  testDir: '../../../',
  testMatch: '**/PurchaseOrderDemoE2eTest.spec.ts',
  fullyParallel: false,
  workers: process.env.CI ? 3 : 1,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    extraHTTPHeaders: tenantAuthCookie ? { cookie: tenantAuthCookie } : {},
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // 统一笔记本基准：13 英寸 MacBook Air 及其他笔记本均使用 1440 × 900 CSS 像素验收。
      name: 'notebook-13-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, hasTouch: false, isMobile: false },
    },
    {
      name: 'pad-landscape-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false },
    },
    {
      name: 'pad-portrait-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
