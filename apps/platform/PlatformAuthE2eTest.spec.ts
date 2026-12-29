import { expect, test } from '@playwright/test'

test('平台管理员可以登录独立平台工作区', async ({ page }) => {
  // Given 平台已经初始化，登录接口返回有效的平台会话
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ initialized: true, canInitialize: false, mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/auth/login', route => route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json', 'set-cookie': 'ztx_platform_session=e2e-session; Path=/api/v1/platform; HttpOnly; SameSite=Strict' },
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))

  // When 管理员从系统入口访问并输入账号密码
  await page.goto('/platform/login')
  await expect(page).toHaveURL(/platform\/login/)
  // Given 密码字段默认隐藏，When 用户切换显隐，Then 输入值与布局保持不变且按钮名称同步更新。
  const passwordInput = page.getByLabel('密码', { exact: true })
  await expect(passwordInput).toHaveAttribute('type', 'password')
  const passwordBounds = await passwordInput.boundingBox()
  await page.getByRole('button', { name: '显示密码' }).click()
  await expect(passwordInput).toHaveAttribute('type', 'text')
  await expect(page.getByRole('button', { name: '隐藏密码' })).toBeVisible()
  const visiblePasswordBounds = await passwordInput.boundingBox()
  expect(visiblePasswordBounds).not.toBeNull()
  expect(passwordBounds).not.toBeNull()
  expect(visiblePasswordBounds!.x).toBe(passwordBounds!.x)
  expect(visiblePasswordBounds!.y).toBe(passwordBounds!.y)
  expect(visiblePasswordBounds!.width).toBe(passwordBounds!.width)
  expect(visiblePasswordBounds!.height).toBe(passwordBounds!.height)
  await page.getByRole('button', { name: '隐藏密码' }).click()
  await expect(passwordInput).toHaveAttribute('type', 'password')
  // Given 用户系统启用了减少动态效果，When 登录页渲染，Then 交互过渡被压缩且控件尺寸不发生变化。
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const submitButton = page.getByRole('button', { name: '安全登录' })
  const submitBefore = await submitButton.boundingBox()
  const reducedMotionDuration = await submitButton.evaluate(element => getComputedStyle(element).transitionDuration)
  expect(Number.parseFloat(reducedMotionDuration)).toBeLessThanOrEqual(0.00001)
  const submitAfter = await submitButton.boundingBox()
  expect(submitBefore).not.toBeNull()
  expect(submitAfter).not.toBeNull()
  expect(submitAfter!.width).toBe(submitBefore!.width)
  expect(submitAfter!.height).toBe(submitBefore!.height)
  // 平台登录页使用纵向标签布局，标签位于输入框上方。
  const usernameLabel = await page.getByText('用户名', { exact: true }).boundingBox()
  const usernameInput = await page.getByLabel('用户名').boundingBox()
  expect(usernameLabel).not.toBeNull()
  expect(usernameInput).not.toBeNull()
  expect(usernameLabel!.y + usernameLabel!.height).toBeLessThanOrEqual(usernameInput!.y + 1)
  await page.getByLabel('用户名').fill('platform.admin')
  await passwordInput.fill('ZtxAdmin123')
  await page.getByRole('button', { name: '安全登录' }).click()

  // Then 登录后进入平台概览
  await expect(page.getByRole('heading', { name: '平台概览' })).toBeVisible()
  await expect(page.getByText('platform.admin').first().first()).toBeVisible()
  await expect(page.getByText('未启用')).toBeVisible()
})

test('首次启动自动显示初始化表单并创建管理员后直接登录', async ({ page }) => {
  // Given 平台尚未初始化，当前请求来自服务器本机或 SSH 本地端口转发
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ initialized: false, canInitialize: true, mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/auth/initialize', route => route.fulfill({
    status: 201,
    headers: { 'content-type': 'application/json', 'set-cookie': 'ztx_platform_session=initialized-session; Path=/api/v1/platform; HttpOnly; SameSite=Strict' },
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))

  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))

  // When 首次访问系统入口
  await page.goto('/platform/login')
  await expect(page.getByRole('heading', { name: '创建平台管理员' })).toBeVisible()
  await page.getByLabel('用户名').fill('platform.admin')
  await page.getByLabel('密码', { exact: true }).fill('ZtxAdmin123')
  await page.getByLabel('确认密码').fill('ZtxAdmin123')
  await page.getByRole('button', { name: '创建平台管理员' }).click()

  // Then 无需重新登录，直接进入平台概览
  await expect(page.getByRole('heading', { name: '平台概览' })).toBeVisible()
  await expect(page.getByText('platform.admin').first()).toBeVisible()
})

test('平台管理员使用统一工作台外壳和独立平台菜单', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/health/live', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ status: 'UP', service: 'ztx-server', version: 'test', startedAt: '2026-11-27T00:00:00Z' }),
  }))
  await page.route('**/health/ready', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ status: 'READY', components: { database: 'UP' } }),
  }))
  await page.route('**/api/v1/platform/operations/status', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ workers: [{ workerId: 'worker-e2e-1', startedAt: '2026-11-27T00:00:00Z', lastSeenAt: '2026-11-27T00:00:00Z', status: 'UP' }] }),
  }))

  // When 平台管理员进入平台管理工作区
  await page.goto('/platform/operations')

  // Then 页面使用统一工作台外壳，但只显示平台管理菜单
  await expect(page.locator('.workspace-header')).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '一级菜单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '全屏' })).toBeVisible()
  await expect(page.getByRole('button', { name: '通知' })).toBeVisible()
  await expect(page.getByRole('button', { name: '平台管理', exact: true })).toBeVisible()
  await expect(page.getByText('运维管理', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('采购管理')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '运维管理' })).toBeVisible()
  await expect(page.getByText('API Server')).toBeVisible()
  await expect(page.getByText('PostgreSQL')).toBeVisible()
  await expect(page.getByText('1 个运行中')).toBeVisible()
  await expect(page.getByText('运行中', { exact: true })).toBeVisible()
})

test('平台管理员可以查看平台安全审计记录', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/audit', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([
      { id: 'event-1', eventType: 'LOGIN', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-2', eventType: 'ADMIN_INITIALIZED', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-3', eventType: 'MFA_LOGIN', outcome: 'FAILURE', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-4', eventType: 'LOGOUT', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-5', eventType: 'PASSWORD_CHANGED', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-6', eventType: 'MFA_ENROLLMENT_STARTED', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-7', eventType: 'MFA_ENABLED', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-8', eventType: 'ADMIN_PASSWORD_RESET', outcome: 'SUCCESS', sourceIp: '127.0.0.1', adminUsername: 'platform.admin', occurredAt: '2026-11-27T00:00:00Z' },
      { id: 'event-9', eventType: 'TENANT_PROVISIONED', outcome: 'SUCCESS', sourceIp: null, adminUsername: 'platform.admin', tenantCode: 'demo', tenantName: '演示企业', occurredAt: '2026-11-27T00:00:00Z' },
    ]),
  }))

  // When 平台管理员打开安全审计
  await page.goto('/platform/audit')

  // Then 可以查看平台安全事件及其操作结果
  await expect(page.getByRole('heading', { name: '安全审计' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '登录', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '平台管理员初始化', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '动态验证码登录', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '退出登录', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '修改密码', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '开始绑定多重身份验证', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '启用多重身份验证', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '重置平台管理员密码', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '租户开通成功', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '演示企业（demo）', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'LOGIN', exact: true })).toHaveCount(0)
  await expect(page.getByRole('cell', { name: '成功', exact: true })).toHaveCount(8)
  await expect(page.getByRole('cell', { name: '失败', exact: true })).toHaveCount(1)
})


test('平台管理员会话不能用于访问企业业务工作区', async ({ page }) => {
  // Given：浏览器只有平台登录入口和平台会话
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ initialized: true, canInitialize: false, mfaEnabled: false }),
  }))
  await page.goto('/platform/login')
  await page.context().addCookies([{
    name: 'ztx_platform_session',
    value: 'platform-only-session',
    url: new URL(page.url()).origin,
    httpOnly: true,
    sameSite: 'Strict',
  }])
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 401, contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '租户登录已失效' } }),
  }))

  // When：平台会话尝试打开企业工作区
  await page.goto('/workspace')

  // Then：平台会话不能替代企业身份，必须进入企业登录入口
  await expect(page).toHaveURL(/\/tenant\/login(?:\?|$)/)
})

test('企业用户会话不能用于访问平台管理工作区', async ({ page }) => {
  // Given：浏览器只有企业登录入口和企业会话
  await page.goto('/tenant/login')
  await page.context().addCookies([{
    name: 'ztx_tenant_session',
    value: 'demo.tenant-only-session-token',
    url: new URL(page.url()).origin,
    httpOnly: true,
    sameSite: 'Strict',
  }])
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 401, contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'PLATFORM_AUTH_REQUIRED', message: '平台登录已失效' } }),
  }))
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ initialized: true, canInitialize: false, mfaEnabled: false }),
  }))

  // When：企业会话尝试打开平台管理工作区
  await page.goto('/platform/admin')

  // Then：企业会话不能替代平台身份，必须进入平台登录入口
  await expect(page).toHaveURL(/\/platform\/login(?:\?|$)/)
})


test('运维管理等待 Worker API 返回后才显示真实实例数量', async ({ page }) => {
  // Given 平台服务健康检查可用，但 Worker 状态请求尚未返回。
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/health/live', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ status: 'UP', service: 'ztx-server', version: 'test', startedAt: '2026-12-15T00:00:00Z' }),
  }))
  await page.route('**/health/ready', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ status: 'READY', components: { database: 'UP' } }),
  }))
  let releaseStatus!: () => void
  const statusGate = new Promise<void>(resolve => { releaseStatus = resolve })
  await page.route('**/api/v1/platform/operations/status', async route => {
    await statusGate
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ workers: [] }) })
  })

  // When 运维页面首次加载且 Worker 状态仍在请求中。
  await page.goto('/platform/operations')

  // Then 不得把尚未返回的空数组误报为零个 Worker。
  await expect(page.getByText('读取中…').first()).toBeVisible()
  await expect(page.getByText('0 个运行中')).toHaveCount(0)

  // When API 明确返回空 Worker 列表。
  releaseStatus()

  // Then 才显示真实的零实例与空状态说明。
  await expect(page.getByText('0 个运行中')).toBeVisible()
  await expect(page.getByText('最近 24 小时未发现 Worker 实例。')).toBeVisible()
})
