import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const baselineEnabled = process.env.ZTX_UPDATE_VISUAL_BASELINES === '1'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      id: 'tenant-user-1',
      username: 'tenant.admin',
      tenantId: 'tenant-1',
      tenantCode: 'demo',
      role: 'TENANT_ADMIN',
    }),
  }))
})

test('工作台视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chrome', '本次视觉基准只覆盖桌面 Web 与 Pad')

  const snapshotName = 'workspace.png'
  const baselinePath = testInfo.snapshotPath(snapshotName)
  test.skip(!baselineEnabled && !existsSync(baselinePath), '尚无经用户确认的视觉基准；设置 ZTX_UPDATE_VISUAL_BASELINES=1 后可生成')

  await page.goto('/workspace')
  await expect(page.getByTestId('workspace-home')).toBeVisible()
  await expect(page).toHaveScreenshot(snapshotName, {
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    maxDiffPixelRatio: 0.01,
  })
})

test('报表视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chrome', '本次视觉基准只覆盖桌面 Web 与 Pad')

  const snapshotName = 'report-overview.png'
  const baselinePath = testInfo.snapshotPath(snapshotName)
  test.skip(!baselineEnabled && !existsSync(baselinePath), '尚无经用户确认的视觉基准；设置 ZTX_UPDATE_VISUAL_BASELINES=1 后可生成')

  await page.goto('/reports/overview')
  await expect(page.getByTestId('report-view')).toBeVisible()
  await expect(page).toHaveScreenshot(snapshotName, {
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    maxDiffPixelRatio: 0.01,
  })
})
