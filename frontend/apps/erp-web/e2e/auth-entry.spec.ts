import { expect, test } from '@playwright/test'

// 场景：未登录用户访问系统时，只能看到独立的企业登录页面
test('企业登录页不显示工作区框架并提供平台管理入口', async ({ page }, testInfo) => {
  await page.goto('/tenant/login')

  await expect(page).toHaveURL(/tenant\/login/)
  await expect(page.getByRole('heading', { name: '企业登录' })).toBeVisible()
  await expect(page.getByLabel('企业编码')).toBeVisible()
  await expect(page.getByLabel('用户名')).toBeVisible()
  await expect(page.locator('#tenant-password')).toBeVisible()
  await expect(page.getByRole('link', { name: '平台管理登录' })).toHaveAttribute('href', '/platform/login')

  await expect(page.getByRole('navigation', { name: '工作区标签' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '一级菜单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '用户账户菜单' })).toHaveCount(0)
  await expect(page.locator('.workspace-footer')).toHaveCount(0)
  // Then 保存企业登录页截图，覆盖桌面与 Pad 视口。
  if (testInfo.project.name === 'chromium' || testInfo.project.name.includes('pad')) await page.screenshot({ path: `artifacts/frontend-visual-captures/tenant-login-${testInfo.project.name}.png`, fullPage: true })
})

// 场景：平台管理员从企业登录页进入独立平台登录页，且可返回企业登录
test('平台管理登录页独立显示并提供企业登录返回入口', async ({ page }, testInfo) => {
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true }),
  }))
  await page.goto('/tenant/login')
  await page.getByRole('link', { name: '平台管理登录' }).click()

  await expect(page).toHaveURL(/platform\/login/)
  await expect(page.getByRole('heading', { name: '平台管理员登录' })).toBeVisible()
  // Then 保存独立平台登录页截图，覆盖桌面与 Pad 视口。
  if (testInfo.project.name === 'chromium' || testInfo.project.name.includes('pad')) await page.screenshot({ path: `artifacts/frontend-visual-captures/platform-login-${testInfo.project.name}.png`, fullPage: true })
  await expect(page.getByRole('link', { name: '返回企业登录' })).toHaveAttribute('href', '/tenant/login')
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '一级菜单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '用户账户菜单' })).toHaveCount(0)
})

// 场景：未登录访问平台管理受保护页面时，必须进入平台管理登录而非企业登录
test('未登录访问平台控制台跳转平台管理登录', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'PLATFORM_AUTH_REQUIRED', message: '平台登录已失效' } }),
  }))
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true }),
  }))
  await page.goto('/platform/admin')

  await expect(page).toHaveURL(/platform\/login/)
  await expect(page.getByRole('heading', { name: '平台管理员登录' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toHaveCount(0)
})


// 场景：根入口在没有有效会话时进入企业登录。
test('根入口在未登录时进入企业登录', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'PLATFORM_AUTH_REQUIRED', message: '平台登录已失效' } }),
  }))
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '企业登录已失效' } }),
  }))

  // When：未登录用户打开系统根入口。
  await page.goto('/')

  // Then：进入企业登录，并保留登录后的默认工作区目标。
  await expect(page).toHaveURL(/tenant\/login\?redirect=%2Fworkspace/)
})


// 场景：访问企业业务页面时保留原始 URL，登录成功后返回原页面。
test('未登录访问企业业务页面应保留 redirect', async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '企业登录已失效' } }),
  }))

  // When：用户直接访问带查询条件的业务列表。
  await page.goto('/developer/lists/purchase_order?status=Draft')

  // Then：登录地址保留完整目标路径和查询参数。
  await expect.poll(() => new URL(page.url()).searchParams.get('redirect'))
    .toBe('/developer/lists/purchase_order?status=Draft')
})


// 场景：认证接口网络故障不能被误判为会话失效。
test('认证接口网络错误时不应错误跳转登录页', async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.abort('failed'))

  // When：用户访问企业工作区，但认证服务暂时无法连接。
  await page.goto('/workspace')

  // Then：保留当前路由，不把网络错误伪装成退出登录。
  await expect(page).toHaveURL(/\/workspace$/)
})
