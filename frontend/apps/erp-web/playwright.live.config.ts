import { defineConfig, devices } from '@playwright/test'

/** 需要真实 ZTX API 已在 localhost:8080 启动；前端由 Playwright 自动启动。 */
const tenantAuthCookie = process.env.ZTX_TENANT_AUTH_COOKIE

export default defineConfig({
  testDir: '../../../',
  testMatch: '**/PurchaseOrderLiveE2eTest.spec.ts',
  fullyParallel: false,
  // 三个视口共用同一个 CI 租户数据库；串行避免一个视口插入记录改变另一个视口的列表排序。
  workers: process.env.CI ? 1 : undefined,
  timeout: 60_000,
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
      // Pad 横屏：桌面浏览器视口 + 触控能力，不启用手机 isMobile 布局。
      name: 'pad-landscape-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false },
    },
    {
      // Pad 竖屏：与演示数据及通用 E2E 使用相同的 768 × 1024 视口。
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
