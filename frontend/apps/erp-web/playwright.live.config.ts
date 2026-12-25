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
      // 13 寸 MacBook Air 网页内容参考视口：1470 × 832 CSS 像素，按常见 16:10 可用布局空间验收。
      name: 'notebook-13-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1470, height: 832 }, deviceScaleFactor: 2, hasTouch: false, isMobile: false },
    },
    {
      // Pad 竖屏：桌面浏览器视口 + 触控能力，不启用手机 isMobile 布局。
      name: 'pad-touch-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false },
    },
    {
      // Pad 横屏：与竖屏使用相同浏览器能力，仅改变方向与可用宽度。
      name: 'pad-landscape-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
