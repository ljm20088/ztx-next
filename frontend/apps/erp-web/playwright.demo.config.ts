import { defineConfig, devices } from '@playwright/test'

/** 需要 CI 已执行 demoDataSeed，并保持真实 ZTX API 在 localhost:8080 可用。 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'purchase-order-demo.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    {
      // 13 寸 MacBook Air 网页内容参考视口：1470 × 832 CSS 像素，覆盖紧凑桌面布局。
      name: 'notebook-13-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1470, height: 832 }, deviceScaleFactor: 2, hasTouch: false, isMobile: false },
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
