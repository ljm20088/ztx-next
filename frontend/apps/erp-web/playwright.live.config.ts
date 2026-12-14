import { defineConfig, devices } from '@playwright/test'

/** 需要真实 ZTX API 已在 localhost:8080 启动；前端由 Playwright 自动启动。 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'purchase-order-live.spec.ts',
  fullyParallel: false,
  timeout: 60_000,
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
      // 以触屏设备的输入能力和平板视口验证 Pad 交互，不把桌面鼠标测试误当成触控验收。
      name: 'pad-touch-chromium',
      use: { ...devices['Pixel 7'], viewport: { width: 820, height: 1180 } },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
