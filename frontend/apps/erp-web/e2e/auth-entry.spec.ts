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
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true, canInitialize: false, mfaEnabled: false }),
  }))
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
  await expect.poll(() => new URL(page.url()).searchParams.get('redirect')).toBe('/workspace')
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


// 场景：平台尚未初始化时，根入口必须先进入平台管理员初始化流程。
test('平台未初始化时根入口进入平台管理员初始化', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: false, canInitialize: true, mfaEnabled: false }),
  }))

  // When：首次访问系统根入口。
  await page.goto('/')

  // Then：显示平台管理员初始化表单，不进入企业登录。
  await expect(page).toHaveURL(/platform\/login/)
  await expect(page.getByRole('heading', { name: '创建平台管理员' })).toBeVisible()
  await expect(page.getByLabel('用户名')).toBeVisible()
  await expect(page.getByLabel('确认密码')).toBeVisible()
  // Then：平台管理员初始化期间不显示企业登录跳转，避免离开首次初始化流程。
  await expect(page.getByRole('link', { name: '返回企业登录' })).toHaveCount(0)
})

// 场景：企业登录不再提供任何公开自助设置入口，受控初始化仍可通过专用入口完成。
test('企业登录提供受控管理员初始化入口并保留凭据保护', async ({ page }) => {
  // When：打开普通企业登录页。
  await page.goto('/tenant/login')

  // Then：企业登录页提供受控初始化入口，但不能绕过一次性凭据校验。
  await expect(page.getByRole('heading', { name: '企业登录' })).toBeVisible()
  await expect(page.getByRole('link', { name: '设置企业管理员账号' })).toHaveAttribute('href', '/tenant/login?setup=1')
  await expect(page.getByLabel('一次性初始化凭据')).toHaveCount(0)

  // When：打开受控初始化入口。
  await page.getByRole('link', { name: '设置企业管理员账号' }).click()

  // Then：必须提供一次性初始化凭据；管理员创建前不提供企业登录返回入口。
  await expect(page.getByRole('heading', { name: '设置企业管理员账号' })).toBeVisible()
  await expect(page.getByLabel('一次性初始化凭据')).toBeVisible()
  await expect(page.getByRole('button', { name: '完成账号设置' })).toBeVisible()
  await expect(page.getByRole('link', { name: '平台管理登录' })).toHaveAttribute('href', '/platform/login')
  await expect(page).toHaveURL(/tenant\/login\?setup=1/)
})

// 场景：平台会话有效时，根入口优先进入平台控制台，不探测企业会话。
test('根入口优先识别有效的平台管理员会话', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true }),
  }))
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'platform-admin-id', username: 'admin', mfaEnabled: false }),
  }))

  // When：已登录平台管理员访问根入口。
  await page.goto('/')

  // Then：进入平台控制台。
  await expect(page).toHaveURL(/platform\/admin$/)
})

// 场景：平台未登录但企业会话有效时，根入口进入企业工作区。
test('根入口识别有效的企业会话', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true }),
  }))
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'PLATFORM_AUTH_REQUIRED', message: '平台登录已失效' } }),
  }))
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ tenantCode: 'demo-east', username: 'admin' }),
  }))

  // When：已登录企业用户访问根入口。
  await page.goto('/')

  // Then：进入企业工作区。
  await expect(page).toHaveURL(/\/workspace$/)
})

// 场景：企业管理员初始化只通过普通登录路由的显式受控模式进入，旧公开路由不存在。
test('受控企业管理员初始化复用登录路由且旧独立路由移除', async ({ page }) => {
  // When：打开企业登录的受控初始化模式。
  await page.goto('/tenant/login?setup=1')

  // Then：需要一次性凭据，不存在独立的旧设置路由。
  await expect(page.getByRole('heading', { name: '设置企业管理员账号' })).toBeVisible()
  await expect(page.getByLabel('一次性初始化凭据')).toBeVisible()
  await expect(page.getByRole('link', { name: '平台管理登录' })).toHaveAttribute('href', '/platform/login')
  await page.goto('/tenant/setup')
  await expect(page).toHaveURL(/tenant\/login/)
})

// 场景：平台初始化状态服务不可用时，不能显示创建管理员或登录表单。
test('平台初始化状态不可用时不显示认证表单', async ({ page }) => {
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'PLATFORM_AUTH_UNAVAILABLE', message: '认证服务暂不可用' } }),
  }))

  // When：根入口无法读取平台初始化状态。
  await page.goto('/')

  // Then：平台入口明确显示错误，不把服务故障误判为首次启动。
  await expect(page).toHaveURL(/platform\/login/)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('auth-form')).toHaveCount(0)
})

// 场景：企业登录表单按 Enter 与点击登录按钮具有相同提交行为。
test('企业登录输入完成后按 Enter 提交登录', async ({ page }) => {
  let loginPayload: unknown
  await page.route('**/api/v1/tenant/auth/login', async route => {
    loginPayload = route.request().postDataJSON()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tenantCode: 'demo', username: 'tenant.admin', role: 'TENANT_ADMIN' }),
    })
  })

  // Given：打开企业登录页并填写完整的登录信息。
  await page.goto('/tenant/login')
  await page.getByLabel('企业编码').fill('demo')
  await page.getByLabel('用户名').fill('tenant.admin')
  await page.locator('#tenant-password').fill('TenantAdmin123')

  // When：在密码输入框按 Enter。
  await page.locator('#tenant-password').press('Enter')

  // Then：提交登录请求并进入企业工作区。
  await expect.poll(() => loginPayload).toEqual({
    tenantCode: 'demo',
    username: 'tenant.admin',
    password: 'TenantAdmin123',
  })
  await expect(page).toHaveURL(/\\/workspace$/)
})


// 场景：平台管理员登录表单按 Enter 与点击登录按钮具有相同提交行为。
test('平台管理员登录输入完成后按 Enter 提交登录', async ({ page }) => {
  let loginPayload: unknown
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ initialized: true, canInitialize: false, mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/auth/login', async route => {
    loginPayload = route.request().postDataJSON()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'platform-admin-1', username: 'platform.admin', mfaEnabled: false }),
    })
  })

  // Given：打开平台管理员登录页并填写登录信息。
  await page.goto('/platform/login')
  await page.getByLabel('用户名').fill('platform.admin')
  await page.locator('#platform-password').fill('PlatformAdmin123')

  // When：在密码输入框按 Enter。
  await page.locator('#platform-password').press('Enter')

  // Then：提交平台登录请求并进入平台概览。
  await expect.poll(() => loginPayload).toEqual({
    username: 'platform.admin',
    password: 'PlatformAdmin123',
  })
  await expect(page).toHaveURL(/\\/platform\\/admin$/)
})

