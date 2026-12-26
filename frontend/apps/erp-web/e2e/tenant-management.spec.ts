import { expect, test } from '@playwright/test'

// 场景：平台管理员创建租户、查看隔离数据库信息并停用租户
test('平台管理员可以创建、查看和停用租户', async ({ page }, testInfo) => {
  // Given 平台管理员已登录，且控制面中尚无租户
  let tenants: Array<Record<string, unknown>> = []
  let tenantAuthCalls = 0
  await page.route('**/api/v1/tenant/auth/me', route => {
    tenantAuthCalls++
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '未登录' } }) })
  })
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/tenants', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: tenants }) })
      return
    }
    tenants = [{
      id: '00000000-0000-0000-0000-000000000006', code: 'acme', name: 'Acme 制造',
      status: 'ACTIVE', databaseName: 'ztx_t_acme_12345678', lastError: null,
    }]
    await route.fulfill({
      status: 201, contentType: 'application/json',
      body: JSON.stringify({ tenant: tenants[0], setupToken: 'tenant-one-time-token' }),
    })
  })
  await page.route('**/api/v1/platform/tenants/*/disable', route => {
    tenants = tenants.map(tenant => ({ ...tenant, status: 'INACTIVE' }))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tenants[0]) })
  })

  // When 平台管理员打开租户管理并开通租户
  await page.goto('/platform/tenants')
  await expect(page.getByRole('heading', { name: '租户管理' })).toBeVisible()
  await expect.poll(() => tenantAuthCalls).toBe(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // Given 桌面与 Pad 可用宽度不同，When 开通表单渲染，Then 字段列数随可用宽度自适应。
  const createFormColumns = await page.locator('.metadata-field-set .grid').first()
    .evaluate(element => new Set(
      Array.from(element.children, child => Math.round(child.getBoundingClientRect().left)),
    ).size)
  expect(createFormColumns).toBeGreaterThanOrEqual(1)
  expect(createFormColumns).toBeLessThanOrEqual(2)
  await expect(page.getByText('暂无租户')).toBeVisible()
  // Then 保存租户管理初始状态截图，覆盖桌面与 Pad 视口。
  if (testInfo.project.name === 'chromium' || testInfo.project.name.includes('pad')) await page.screenshot({ path: `artifacts/frontend-visual-captures/tenant-management-${testInfo.project.name}.png`, fullPage: true })
  await page.locator('form').getByLabel('租户编码').fill('acme')
  await page.locator('form').getByLabel('租户名称').fill('Acme 制造')
  await page.getByRole('button', { name: '创建并开通' }).click()

  // Then 页面显示新租户、独立数据库标识和一次性初始化凭据
  await expect(page.getByText('acme', { exact: true })).toBeVisible()
  await expect(page.getByText('ztx_t_acme_12345678')).toBeVisible()
  await expect(page.getByText('tenant-one-time-token')).toBeVisible()

  // When 平台管理员停用租户
  await page.getByRole('button', { name: '停用' }).click()

  // Then 租户状态更新为已停用
  await expect(page.getByText('已停用')).toBeVisible()
})


test('租户列表区分加载中与真实空列表', async ({ page }) => {
  // Given 租户列表请求暂不返回，平台管理员会话有效。
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  let releaseLoad!: () => void
  const loadGate = new Promise<void>(resolve => { releaseLoad = resolve })
  await page.route('**/api/v1/platform/tenants', async route => {
    await loadGate
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) })
  })

  // When 页面打开且列表请求尚未完成。
  await page.goto('/platform/tenants')

  // Then 显示加载状态，不提前把尚未返回的数据误报为空列表。
  await expect(page.getByText('正在加载租户')).toBeVisible()
  await expect(page.getByText('暂无租户')).toHaveCount(0)

  // When API 明确返回空列表。
  releaseLoad()

  // Then 才显示真实空状态。
  await expect(page.getByText('暂无租户')).toBeVisible()
})

test('租户管理中的长错误信息可以完整换行', async ({ page }) => {
  // Given 租户清单 API 返回包含长引用标识的错误信息。
  const longMessage = 'Provisioning failed: migration reference ' + 'migration_2026_12_15_customer_schema_validation_'.repeat(4)
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/tenants', route => route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_LIST_FAILED', message: longMessage } }),
  }))

  // When 页面读取租户清单失败。
  await page.goto('/platform/tenants')

  // Then 错误可读、长标识不会撑破卡片，且列表显示失败而非空列表。
  const errorAlert = page.locator('[data-empty-state][role="alert"]')
  await expect(errorAlert).toBeVisible()
  await expect(errorAlert).toContainText(longMessage)
  const errorText = errorAlert.locator('p')
  expect(await errorText.evaluate(element => ['anywhere', 'break-word'].includes(getComputedStyle(element).overflowWrap))).toBe(true)
  expect(await errorAlert.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(page.getByText('租户清单暂不可用')).toBeVisible()
  await expect(page.getByText('暂无租户')).toHaveCount(0)
})
