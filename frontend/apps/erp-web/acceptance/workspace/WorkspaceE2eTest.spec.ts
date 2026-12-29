import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // 工作区用例预置租户会话；未登录与会话过期由 tenant-auth.spec.ts 单独验证。
  await page.route(url => decodeURIComponent(url.pathname) === '/api/v1/documents/Option Dictionary', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [{ id: 'dictionary-1', dictionary_code: 'purchase_order_status' }], total: 1, page: 1, pageSize: 100 }),
  }))
  await page.route(url => decodeURIComponent(url.pathname) === '/api/v1/documents/Option Dictionary/dictionary-1', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'dictionary-1', items: [
      { value: 'Draft', label: '未审核', status: 'Active' },
      { value: 'Open', label: '打开', status: 'Active' },
      { value: 'Closed', label: '关闭', status: 'Active' },
      { value: 'Cancelled', label: '取消', status: 'Active' },
    ] }),
  }))
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-user-1', username: 'tenant.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
})


async function expectCurrentNavigation(page: Page, moduleLabel: string, categoryLabel: string) {
  const navigation = page.getByRole('complementary', { name: '一级菜单' })
  await expect(navigation.locator('.module-entry.is-active')).toHaveAttribute('aria-label', moduleLabel)
  const inlineCategory = navigation.locator('.category-entry.is-current')
  if (await inlineCategory.count()) {
    await expect(inlineCategory).toHaveText(categoryLabel)
    return
  }

  // Pad 默认使用折叠导航；展开当前一级模块后，校验 Teleport 中的二级分类仍指向当前页签。
  await navigation.getByRole('button', { name: moduleLabel, exact: true }).click()
  const popover = page.locator('.collapsed-category-popover')
  await expect(popover.locator('.category-entry.is-current')).toHaveText(categoryLabel)
  const [popoverBounds, headerBounds] = await Promise.all([
    popover.boundingBox(),
    page.locator('.workspace-header').boundingBox(),
  ])
  expect(popoverBounds).not.toBeNull()
  expect(headerBounds).not.toBeNull()
  // Given Pad 折叠导航弹出二级菜单，When 菜单显示，Then 顶部页签必须保持可点击。
  expect(popoverBounds!.y).toBeGreaterThanOrEqual(headerBounds!.y + headerBounds!.height + 7)
}


test('导航折叠按钮随状态移动并支持双击标签切换', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', '桌面按钮位置与鼠标双击仅在桌面 Chromium 项目验收')
  // Given 用户在桌面宽度打开工作区，并清除此前保存的导航偏好。
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => window.localStorage.removeItem('ztx-nav-collapsed'))
  await page.goto('/workspace')

  const brand = page.locator('.brand-lockup')
  const sidebar = page.getByRole('complementary', { name: '一级菜单' })
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  const collapseButton = page.getByRole('button', { name: '折叠导航栏' })

  // Then 展开时按钮位于品牌区右侧，品牌名称和标识同时可见。
  await expect(collapseButton).toBeVisible()
  await expect(brand.getByText('ZTX ERP', { exact: true })).toBeVisible()
  const [brandBounds, collapseBounds] = await Promise.all([
    brand.boundingBox(),
    collapseButton.boundingBox(),
  ])
  expect(brandBounds).not.toBeNull()
  expect(collapseBounds).not.toBeNull()
  expect(collapseBounds!.x).toBeGreaterThan(brandBounds!.x + brandBounds!.width / 2)

  // Then 导航底部不再显示固定的演示环境标识或折叠按钮。
  await expect(page.locator('.rail-footer')).toHaveCount(0)
  await expect(page.getByText('演示环境', { exact: true })).toHaveCount(0)

  // When 双击工作台标签，Then 导航折叠，品牌图形保留，按钮移动到工作台标签左侧。
  await tabs.locator('.workspace-tab[aria-current="page"]').dblclick()
  await expect(sidebar).toHaveClass(/is-collapsed/)
  await expect(brand.locator('[aria-hidden="true"]')).toBeVisible()
  await expect(brand.getByText('ZTX ERP', { exact: true })).toHaveCount(0)
  const expandButton = page.getByRole('button', { name: '展开导航栏' })
  await expect(expandButton).toBeVisible()
  const [expandBounds, firstTabBounds] = await Promise.all([
    expandButton.boundingBox(),
    tabs.locator('.workspace-tab-item').first().boundingBox(),
  ])
  expect(expandBounds).not.toBeNull()
  expect(firstTabBounds).not.toBeNull()
  expect(expandBounds!.x + expandBounds!.width).toBeLessThanOrEqual(firstTabBounds!.x)

  // When 点击标签栏左侧的展开按钮，Then 导航恢复，按钮返回品牌区右侧。
  await expandButton.click()
  await expect(sidebar).not.toHaveClass(/is-collapsed/)
  await expect(collapseButton).toBeVisible()
  await expect(brand.getByText('ZTX ERP', { exact: true })).toBeVisible()
})

test('Pad 触屏双击工作区标签可切换导航状态', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('pad-'), '真实触屏双击仅在 Pad 项目验收')
  // Given Pad 项目使用自身配置的横屏 / 竖屏视口和触控能力。
  await page.addInitScript(() => window.localStorage.removeItem('ztx-nav-collapsed'))
  await page.goto('/workspace')

  const viewportWidth = await page.evaluate(() => window.innerWidth)
  expect([768, 1180]).toContain(viewportWidth)
  const sidebar = page.getByRole('complementary', { name: '一级菜单' })
  const brand = page.locator('.brand-lockup')
  const tab = page.locator('.workspace-tab[aria-current="page"]')
  const initialCollapsed = await sidebar.evaluate(element => element.classList.contains('is-collapsed'))

  const tapActiveTabTwice = async () => {
    const bounds = await tab.boundingBox()
    expect(bounds).not.toBeNull()
    const x = bounds!.x + bounds!.width / 2
    const y = bounds!.y + bounds!.height / 2
    // When 连续两次真实触屏点击同一标签，Then 浏览器应触发标签双击行为。
    await page.touchscreen.tap(x, y)
    await page.touchscreen.tap(x, y)
  }

  await tapActiveTabTwice()
  if (initialCollapsed) {
    await expect(sidebar).not.toHaveClass(/is-collapsed/)
    await expect(brand.getByText('ZTX ERP', { exact: true })).toBeVisible()
  } else {
    await expect(sidebar).toHaveClass(/is-collapsed/)
    await expect(brand.locator('[aria-hidden="true"]')).toBeVisible()
  }
  // Then 真实触摸操作不得把 Pad 测试视口重置为桌面宽度。
  expect(await page.evaluate(() => window.innerWidth)).toBe(viewportWidth)

  // When 再次真实双击当前标签，Then 导航恢复原来的状态。
  await tapActiveTabTwice()
  if (initialCollapsed) await expect(sidebar).toHaveClass(/is-collapsed/)
  else await expect(sidebar).not.toHaveClass(/is-collapsed/)
  expect(await page.evaluate(() => window.innerWidth)).toBe(viewportWidth)
})

test('工作区内容区扩大左右可用宽度并延伸到视口底部', async ({ page }) => {
  // Given 桌面工作区，主内容区采用 16px 左右留白、12px 顶部留白且不额外占用底部空间。
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/workspace')
  const shell = page.locator('.ztx-shell')
  const main = page.locator('.workspace-main')
  await expect(shell).toBeVisible()
  await expect.poll(() => shell.evaluate(element => element.getBoundingClientRect().height)).toBe(800)
  const desktopSpacing = await main.evaluate(element => {
    const style = getComputedStyle(element)
    const bounds = element.getBoundingClientRect()
    return {
      left: Number.parseFloat(style.paddingLeft),
      right: Number.parseFloat(style.paddingRight),
      top: Number.parseFloat(style.paddingTop),
      bottom: Number.parseFloat(style.paddingBottom),
      bottomEdge: bounds.bottom,
    }
  })
  expect(desktopSpacing).toEqual({ left: 16, right: 16, top: 12, bottom: 0, bottomEdge: 800 })

  // When 切换到 Pad 横屏和竖屏，Then 左右留白收紧为 12px，内容仍延伸到屏幕底部。
  for (const viewport of [{ width: 1024, height: 768 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport)
    await expect.poll(() => main.evaluate(element => Number.parseFloat(getComputedStyle(element).paddingLeft))).toBe(12)
    const spacing = await main.evaluate(element => {
      const style = getComputedStyle(element)
      const bounds = element.getBoundingClientRect()
      return {
        right: Number.parseFloat(style.paddingRight),
        bottom: Number.parseFloat(style.paddingBottom),
        bottomEdge: bounds.bottom,
      }
    })
    expect(spacing).toEqual({ right: 12, bottom: 0, bottomEdge: viewport.height })
  }

  const viewportHeights = await page.evaluate(() => ({
    shell: document.querySelector('.ztx-shell')!.getBoundingClientRect().height,
    body: document.querySelector('.workspace-body')!.getBoundingClientRect().height,
    topbar: document.querySelector('.workspace-header')!.getBoundingClientRect().height,
  }))
  expect(viewportHeights).toEqual({ shell: 1024, body: 980, topbar: 44 })
})

test('工作区使用本地 Inter 字体资源并保留系统中文回退', async ({ page }) => {
  // Given 用户进入工作区，页面使用品牌字体栈。
  const fontResponsePromise = page.waitForResponse(response => response.url().endsWith('/fonts/InterVariable.woff2'))
  await page.goto('/workspace')

  // When 浏览器加载并显式请求本地 Inter 字体。
  const fontResponse = await fontResponsePromise
  expect(fontResponse.status()).toBe(200)
  const fontState = await page.evaluate(async () => {
    const loadedFaces = await document.fonts.load('400 13px Inter')
    return {
      loaded: loadedFaces.some(face => face.status === 'loaded'),
      available: document.fonts.check('400 13px Inter'),
      family: getComputedStyle(document.body).fontFamily,
    }
  })

  // Then Inter 确实从本地资源加载，中文仍有 macOS / Windows 系统字体回退。
  expect(fontState.loaded).toBe(true)
  expect(fontState.available).toBe(true)
  expect(fontState.family).toContain('Inter')
  expect(fontState.family).toContain('PingFang SC')
  expect(fontState.family).toContain('Microsoft YaHei')

  // Then 在 Windows / macOS CI 中保存真实系统字体回退下的中文界面截图，供人工检查字形与排版。
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const platform = process.platform === 'win32' ? 'windows' : 'macos'
    await page.screenshot({ path: `artifacts/frontend-visual-captures/workspace-font-${platform}.png`, fullPage: true })
  }
})

test('触屏设备的常用交互控件提供至少 40px 热区', async ({ page }, testInfo) => {
  // Given 该用例在触屏指针环境运行，模拟 Pad / 触屏控件热区策略
  test.skip(!testInfo.project.name.startsWith('pad-'), '桌面鼠标指针保留紧凑控件尺寸')
  await page.goto('/workspace')

  // When 读取触屏设备的设计 Token 与顶部图标按钮尺寸
  const sizes = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const icons = Array.from(document.querySelectorAll('.header-actions button')).map(button => {
      const bounds = button.getBoundingClientRect()
      return { width: bounds.width, height: bounds.height }
    })
    return {
      controlSm: root.getPropertyValue('--ztx-control-height-sm').trim(),
      control: root.getPropertyValue('--ztx-control-height').trim(),
      controlLg: root.getPropertyValue('--ztx-control-height-lg').trim(),
      iconToken: root.getPropertyValue('--ztx-icon-button-size').trim(),
      icons,
    }
  })

  // Then 小型控件与常规控件至少 40px，大型控件 44px，顶栏三个图标按钮的实际热区统一不低于 40px
  expect(sizes).toEqual({
    controlSm: '40px',
    control: '40px',
    controlLg: '44px',
    iconToken: '40px',
    icons: [{ width: 40, height: 40 }, { width: 40, height: 40 }, { width: 40, height: 40 }],
  })
})

test('图标按钮 Tooltip 可通过键盘焦点触发并由 Escape 关闭', async ({ page }) => {
  // Given 用户使用键盘进入工作区。
  await page.goto('/workspace')
  const trigger = page.getByRole('button', { name: '全屏' })

  // When 键盘焦点移动到图标按钮并等待 Tooltip 延迟。
  await trigger.focus()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toHaveText('全屏')
  const tooltipBounds = await tooltip.boundingBox()
  const viewport = page.viewportSize()
  expect(tooltipBounds).not.toBeNull()
  expect(tooltipBounds!.x).toBeGreaterThanOrEqual(0)
  expect(tooltipBounds!.y).toBeGreaterThanOrEqual(0)
  expect(tooltipBounds!.x + tooltipBounds!.width).toBeLessThanOrEqual(viewport!.width)
  expect(tooltipBounds!.y + tooltipBounds!.height).toBeLessThanOrEqual(viewport!.height)

  // Then Tooltip 可见；按 Escape 后关闭，焦点仍保留在触发按钮。
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
  await expect(trigger).toBeFocused()
})


test('工作台展示指标、趋势、待办和最近业务记录区域', async ({ page }) => {
  // Given 用户进入工作台首页
  await page.goto('/workspace')

  // Then 工作台按仪表盘布局呈现 KPI、业务趋势、待办和最近业务记录
  await expect(page.getByTestId('workspace-kpi')).toHaveCount(4)
  await expect(page.getByTestId('business-trend')).toBeVisible()
  await expect(page.getByTestId('pending-items')).toBeVisible()
  await expect(page.getByTestId('recent-business')).toBeVisible()
  // Given 工作台最近业务记录包含日期列。
  const dateCell = page.getByTestId('workspace-date-cell').first()
  const dateHeader = page.getByRole('columnheader', { name: '日期' })
  // Then 日期列居中并使用等宽数字，桌面与 Pad 保持同一日期排版规则。
  await expect(dateCell).toHaveCSS('text-align', 'center')
  await expect(dateCell).toHaveClass(/tabular-nums/)
  await expect(dateHeader).toHaveCSS('text-align', 'center')
  await expect(dateCell).toHaveText('2026-11-10')
  await expect(page.getByTestId('workspace-kpi-value')).toHaveCount(4)
  await expect(page.getByTestId('workspace-kpi-unit')).toHaveCount(3)
  await expect(page.getByTestId('workspace-kpi-trend')).toHaveCount(4)
  await expect(page.getByTestId('business-trend-unit')).toContainText('金额单位：万元')
  await expect(page.getByText('让协同更高效')).toHaveCount(0)
  await expect(page.getByText('工作台示例数据仅用于界面预览')).toBeVisible()
})

test('Pad 竖屏工作台最近业务记录可发现并键盘访问横向滚动', async ({ page }) => {
  // Given 用户选择展开导航，并在 Pad 竖屏查看较窄主内容区的表格滚动行为
  await page.addInitScript(() => window.localStorage.setItem('ztx-nav-collapsed', 'false'))
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/workspace')

  // When 最近业务记录表格因最小宽度产生横向溢出
  const scrollRegion = page.getByRole('region', { name: '最近业务记录表格，可横向滚动查看全部字段' })
  await expect(scrollRegion).toBeVisible()
  await expect(scrollRegion).toHaveAttribute('tabindex', '0')
  await expect(page.getByText('可横向滚动查看全部字段')).toBeVisible()
  await expect.poll(() => scrollRegion.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)

  // Then 用户可通过键盘聚焦滚动区域，并滚动到最右侧查看状态等末端字段
  await scrollRegion.focus()
  await expect(scrollRegion).toBeFocused()
  await scrollRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
  await expect.poll(() => scrollRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
  await expect(scrollRegion.locator('tbody tr').first().locator('td').last()).toBeVisible()
})

test('全局错误提示支持长错误编号换行、复制和关闭', async ({ page, context }) => {
  // Given 用户进入工作区并允许浏览器剪贴板操作
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/workspace')

  // When 页面收到未处理的异步异常
  await page.evaluate(() => {
    window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.resolve(),
      reason: new Error('test error'),
    }))
  })

  // Then 全局错误提示显示错误编号，长 UUID 可换行且不会撑破弹层
  const notice = page.getByRole('alert')
  await expect(notice).toBeVisible()
  // Then 全局 Toast 在桌面与触屏视口内完整显示，不被边缘裁切。
  const noticeBounds = await notice.boundingBox()
  const viewport = page.viewportSize()
  expect(noticeBounds).not.toBeNull()
  expect(noticeBounds!.x).toBeGreaterThanOrEqual(0)
  expect(noticeBounds!.y).toBeGreaterThanOrEqual(0)
  expect(noticeBounds!.x + noticeBounds!.width).toBeLessThanOrEqual(viewport!.width)
  expect(noticeBounds!.y + noticeBounds!.height).toBeLessThanOrEqual(viewport!.height)
  const copyButton = notice.getByRole('button', { name: /^复制错误编号：/ })
  await expect(copyButton).toBeVisible()
  const traceId = (await copyButton.textContent())!.replace('复制错误编号：', '').trim()
  expect(traceId).toMatch(/^[0-9a-f-]{36}$/i)
  await expect.poll(() => copyButton.evaluate(element => getComputedStyle(element).wordBreak)).toBe('break-all')

  // When 用户复制错误编号并关闭提示
  await copyButton.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(traceId)
  await notice.getByRole('button', { name: '关闭通知' }).click()

  // Then 提示关闭且页面仍可正常操作
  await expect(notice).toBeHidden()
  await expect(page.getByTestId('workspace-home')).toBeVisible()
})

test('工作区首屏与页面截图', async ({ page }, testInfo) => {
  // Given 用户打开 ZTX Web 工作区
  await page.goto('/workspace')

  // When 页面完成加载
  await expect(page.getByTestId('workspace-home')).toBeVisible()

  // Then 展示工作区标签、一级菜单和主内容区，并保存可复现截图
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '一级菜单' })).toBeVisible()
  // Then 一级导航以 ERP 业务模块为主，管理功能集中收纳
  for (const module of ['采购管理', '销售管理', '库存管理', '生产管理', '财务管理', '质量管理', '报表分析', '管理中心']) {
    await expect(page.getByRole('button', { name: module, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: '平台管理', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '企业管理', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '开发中心', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '系统设置', exact: true })).toHaveCount(0)

  // Then 品牌区与左侧导航同宽对齐，顶部品牌区和标签区保持紧凑高度
  const headerLayout = await page.evaluate(() => {
    const header = document.querySelector('.workspace-header')!.getBoundingClientRect()
    const brand = document.querySelector('.workspace-header .brand-lockup')!.getBoundingClientRect()
    const sidebar = document.querySelector('.ztx-sidebar')!.getBoundingClientRect()
    return { headerHeight: header.height, brandWidth: brand.width, sidebarWidth: sidebar.width, brandBottom: brand.bottom, sidebarTop: sidebar.top }
  })
  expect(headerLayout.headerHeight).toBe(44)
  expect(headerLayout.brandWidth).toBe(headerLayout.sidebarWidth)
  expect(Math.abs(headerLayout.brandBottom - headerLayout.sidebarTop)).toBeLessThan(1)
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: 'artifacts/frontend-visual-captures/workspace-desktop.png', fullPage: true })

})

test('一级点击、二级悬停后指针可移入三级浮层', async ({ page }, testInfo) => {
  // Given 该场景验证桌面端 hover；触屏端由点击交互用例覆盖
  test.skip(testInfo.project.name.startsWith('pad-'), 'Pad 触控端不依赖 hover，使用点击交互')

  // Given 用户位于工作台，并为新接入的元数据设计器提供空定义列表
  await page.route('**/api/v1/tenant/metadata/doctypes', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }),
  }))
  await page.goto('/workspace')

  // When 点击一级菜单“管理中心”，悬停二级菜单“低代码开发”
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  await category.hover()

  // Then 三级功能菜单出现；鼠标停留在二级菜单上超过关闭延时，也不应被误判为离开导航。
  const feature = page.getByRole('menuitem', { name: /DocType 管理/ })
  await expect(feature).toBeVisible()
  await page.waitForTimeout(300)
  await expect(feature).toBeVisible()

  // When 鼠标从二级菜单移动到右侧三级浮层
  await feature.hover()

  // Then 浮层不会因指针经过菜单间隙而关闭
  await expect(feature).toBeVisible()

  // When 点击三级功能
  await feature.click()

  // Then 对应页面进入顶部工作区标签
  await expect(page.getByRole('heading', { name: 'DocType 元数据设计器' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' }).getByText('DocType 管理')).toBeVisible()
})

test('二级菜单可点击展开并通过 Escape 关闭', async ({ page }) => {
  // Given 用户打开管理中心一级菜单
  await page.goto('/workspace')
  await page.getByRole('button', { name: '管理中心', exact: true }).click()

  // When 点击二级菜单“系统配置”
  await page.getByRole('button', { name: '系统配置', exact: true }).click()

  // Then 当前阶段仍提供的系统配置功能可见
  await expect(page.getByRole('menuitem', { name: /界面偏好/ })).toBeVisible()

  // When 按下 Escape
  await page.keyboard.press('Escape')

  // Then 三级浮层关闭
  await expect(page.getByRole('menu', { name: '系统配置功能菜单' })).toBeHidden()
})

test('键盘方向键可以展开三级菜单并移动焦点', async ({ page }) => {
  // Given 用户使用键盘聚焦二级菜单
  await page.goto('/workspace')
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  await category.focus()

  // When 按下右方向键
  await page.keyboard.press('ArrowRight')

  // Then 三级菜单打开且焦点进入首个功能
  await expect(page.getByRole('menuitem', { name: /DocType 管理/ })).toBeFocused()
})

test('Pad 触控下可点击展开三级菜单', async ({ page }, testInfo) => {
  // Given 用户使用当前 Pad 横屏或竖屏项目的视口与触控输入
  test.skip(!testInfo.project.name.startsWith('pad-'), '桌面端菜单交互由悬停与键盘用例覆盖')
  await page.goto('/workspace')

  // When 点击一级与二级菜单
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  await page.getByRole('button', { name: '低代码开发', exact: true }).click()

  // Then 三级功能可见且可点击
  await expect(page.getByRole('menuitem', { name: /表单设计器/ })).toBeVisible()
  await page.getByRole('menuitem', { name: /表单设计器/ }).click()
  await expect(page.getByTestId('placeholder-state')).toHaveText('该功能尚未开放')
})


test('导航首次访问按视口自适应，用户手动偏好优先于响应式默认值', async ({ page }, testInfo) => {
  // Given 用户首次访问工作区，先清除旧版本保存的手动偏好。
  await page.addInitScript(() => {
    // Given Playwright 用同一页面执行 reload，When 页面重新初始化，Then 仅首次清理旧偏好，不能删除刚验证的用户选择。
    if (window.sessionStorage.getItem('__ztx-nav-test-initialized') === 'true') return
    window.localStorage.removeItem('ztx-nav-collapsed')
    window.sessionStorage.setItem('__ztx-nav-test-initialized', 'true')
  })
  const initialViewport = page.viewportSize()
  expect(initialViewport).not.toBeNull()
  const initialCollapsed = initialViewport!.width <= 1024
  await page.goto('/workspace')

  async function expectNavigationState(collapsed: boolean) {
    if (collapsed) {
      await expect(page.getByRole('button', { name: '展开导航栏' })).toBeVisible()
      await expect(page.locator('.inline-category-list')).toBeHidden()
      await expect(page.locator('.ztx-sidebar')).toHaveClass(/is-collapsed/)
      await expect.poll(() => page.locator('.ztx-sidebar').evaluate(element => Math.round(element.getBoundingClientRect().width))).toBe(64)
    } else {
      await expect(page.getByRole('button', { name: '折叠导航栏' })).toBeVisible()
      await expect(page.locator('.inline-category-list')).toBeVisible()
      await expect(page.locator('.ztx-sidebar')).not.toHaveClass(/is-collapsed/)
      await expect.poll(() => page.locator('.ztx-sidebar').evaluate(element => Math.round(element.getBoundingClientRect().width))).toBe(240)
    }
    await expect.poll(async () => page.evaluate(() => Math.abs(
      document.querySelector('.workspace-header .brand-lockup')!.getBoundingClientRect().width -
      document.querySelector('.ztx-sidebar')!.getBoundingClientRect().width
    ))).toBeLessThan(1)
  }

  // Then 无手动偏好时，1024px 及以下折叠，大于 1024px 展开；侧栏实际宽度分别为 64px / 240px。
  await expectNavigationState(initialCollapsed)
  expect(await page.evaluate(() => localStorage.getItem('ztx-nav-collapsed'))).toBeNull()

  // Then 截取首次访问时的默认导航状态，确保 Pad 竖屏截图展示自动折叠，而不是后续测试中的手动展开状态。
  await page.screenshot({
    path: `artifacts/frontend-visual-captures/workspace-nav-default-${testInfo.project.name}.png`,
    fullPage: true,
  })

  // When 连续改变视口宽度，Then 768 / 820 / 900 / 1024px 均折叠，1025 / 1180 / 1440px 均展开。
  for (const width of [768, 820, 900, 1024]) {
    await page.setViewportSize({ width, height: initialViewport!.height })
    await expectNavigationState(true)
    expect(await page.evaluate(() => localStorage.getItem('ztx-nav-collapsed'))).toBeNull()
  }
  for (const width of [1025, 1180, 1440]) {
    await page.setViewportSize({ width, height: initialViewport!.height })
    await expectNavigationState(false)
    expect(await page.evaluate(() => localStorage.getItem('ztx-nav-collapsed'))).toBeNull()
  }
  await page.setViewportSize(initialViewport!)
  await expectNavigationState(initialCollapsed)

  // When 用户手动选择与当前自动默认值相反的状态，Then 该选择成为明确偏好。
  await page.getByRole('button', { name: initialCollapsed ? '展开导航栏' : '折叠导航栏' }).click()
  const manualCollapsed = !initialCollapsed
  await expectNavigationState(manualCollapsed)
  expect(await page.evaluate(() => localStorage.getItem('ztx-nav-collapsed'))).toBe(String(manualCollapsed))

  // When 再次跨越断点并刷新，Then 响应式默认值不得覆盖用户的明确选择。
  await page.setViewportSize({ width: manualCollapsed ? 1180 : 768, height: initialViewport!.height })
  await expectNavigationState(manualCollapsed)
  await page.reload()
  await expectNavigationState(manualCollapsed)

  // Given 用户需要访问折叠导航中的模块，When 点击 / 悬停一级模块图标。
  if (!manualCollapsed) await page.getByRole('button', { name: '折叠导航栏' }).click()
  await expectNavigationState(true)
  const management = page.getByRole('button', { name: '管理中心', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await management.click()
  else await management.hover()

  // Then 折叠模式弹出带模块标题的二级菜单，并可访问三级功能。
  await expect(page.locator('.collapsed-category-popover')).toBeVisible()
  await expect(page.locator('.collapsed-menu-heading')).toHaveText('管理中心')
  const lowCode = page.getByRole('button', { name: '低代码开发', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await lowCode.click()
  else await lowCode.hover()
  await expect(page.getByRole('menuitem', { name: /DocType 管理/ })).toBeVisible()

  // When 用户主动展开导航并刷新，Then 展开偏好仍被持久化。
  await page.getByRole('button', { name: '展开导航栏' }).click()
  await expectNavigationState(false)
  await page.reload()
  await expectNavigationState(false)
})


test('折叠导航下悬停菜单跟随一级图标，鼠标离开后关闭', async ({ page }, testInfo) => {
  // Given 桌面端用户已折叠导航栏
  test.skip(testInfo.project.name.startsWith('pad-'), 'Pad 触控端使用点击展开，不验证悬停行为')
  await page.goto('/workspace')
  await page.getByRole('button', { name: '折叠导航栏' }).click()

  // When 鼠标悬停管理中心图标
  const module = page.getByRole('button', { name: '管理中心', exact: true })
  await module.hover()
  const popover = page.locator('.collapsed-category-popover')

  // Then 二级菜单显示模块标题，且顶部跟随当前图标垂直定位
  await expect(popover).toBeVisible()
  await expect(popover.locator('.collapsed-menu-heading')).toHaveText('管理中心')
  const alignment = await page.evaluate(() => {
    const trigger = document.querySelector('.module-entry[aria-label="管理中心"]')!.getBoundingClientRect()
    const menu = document.querySelector('.collapsed-category-popover')!.getBoundingClientRect()
    const heading = document.querySelector('.collapsed-menu-heading')!.getBoundingClientRect()
    const firstItem = document.querySelector('.collapsed-category-popover .category-entry')!.getBoundingClientRect()
    return { triggerTop: trigger.top, menuTop: menu.top, headingBottom: heading.bottom, firstItemTop: firstItem.top, menuLeft: menu.left, triggerRight: trigger.right }
  })
  // Then 弹窗标题位于上方，第一个菜单项与触发图标对齐，鼠标右移可直接进入菜单项。
  expect(alignment.menuTop).toBeLessThan(alignment.triggerTop)
  expect(alignment.headingBottom).toBeLessThanOrEqual(alignment.firstItemTop)
  expect(Math.abs(alignment.triggerTop - alignment.firstItemTop)).toBeLessThan(2)
  expect(alignment.menuLeft).toBeGreaterThanOrEqual(alignment.triggerRight - 1)

  // When 悬停二级分类，再移动到三级功能菜单
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  await expect(category).toBeVisible()
  // Given 折叠菜单已打开且二级项已经渲染，When 指针移入二级项中心，Then 触发真实 pointerenter 而不触发自动滚动导致的 DOM 重挂载竞态。
  const categoryBox = await category.boundingBox()
  if (!categoryBox) throw new Error('二级菜单项未取得可见边界')
  await page.mouse.move(categoryBox.x + categoryBox.width / 2, categoryBox.y + categoryBox.height / 2)
  const featureMenu = page.locator('.feature-flyout')
  await expect(featureMenu).toBeVisible()
  await expect(featureMenu.locator('.flyout-heading')).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'DocType 管理' }).hover()

  // Then 点击事件不会反向关闭已由悬停打开的三级菜单
  await category.click()
  await expect(featureMenu).toBeVisible()

  // When 鼠标离开模块图标和二级菜单区域，移入导航列表下方的空白区。
  const navigationBounds = await page.locator('.sidebar-navigation').boundingBox()
  if (!navigationBounds) throw new Error('导航区域未取得可见边界')
  await page.mouse.move(
    navigationBounds.x + navigationBounds.width / 2,
    navigationBounds.y + navigationBounds.height - 8,
  )
  // Then 二级与三级菜单一起关闭，即使指针仍在侧栏范围内
  await expect(popover).toBeHidden()
  await expect(featureMenu).toBeHidden()
})

test('平台管理员工作区复用统一外壳并提供平台账户安全', async ({ page }) => {
  // Given：当前浏览器持有有效的平台管理员会话
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'admin-1', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.goto('/platform/admin')

  // Then：平台管理员进入独立平台工作区，账户安全内容直接可见
  await expect(page.locator('.workspace-header')).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '一级菜单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '平台管理', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '全屏' })).toBeVisible()
  await expect(page.getByRole('button', { name: '通知' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '平台概览' })).toBeVisible()
  await expect(page.locator('#account-security')).toBeVisible()
  await expect(page.locator('#password-settings')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '更新密码' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '工作区标签' }).getByText('平台概览')).toBeVisible()
  await expect(page.getByText('采购管理')).toHaveCount(0)

  // Then 平台概览标题使用页面标题令牌
  const adminTypography = await page.evaluate(() => {
    const title = document.querySelector('[data-testid="platform-admin-heading"] h1')!
    const style = getComputedStyle(title)
    return {
      pageTitle: style.fontSize,
      lineHeightRatio: Number((parseFloat(style.lineHeight) / parseFloat(style.fontSize)).toFixed(2)),
      fontWeight: style.fontWeight,
    }
  })
  expect(adminTypography).toEqual({ pageTitle: '22px', lineHeightRatio: 1.3, fontWeight: '600' })
})

test('平台管理员用户菜单仅提供修改密码和真实注销', async ({ page }) => {
  // Given：当前浏览器持有有效的平台管理员会话。
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'admin-1', username: 'platform.admin', mfaEnabled: false }),
  }))
  await page.route('**/api/v1/platform/auth/logout', route => route.fulfill({ status: 204 }))
  await page.goto('/platform/admin')

  // When：打开右上角账户菜单。
  await page.getByRole('button', { name: '用户账户菜单' }).click()

  // Then：显示当前平台身份及平台专属入口，不出现企业账户入口。
  await expect(page.getByText('platform.admin', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('menu', { name: '用户账户菜单' }).getByText('平台管理员', { exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '修改密码' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '账户与安全' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '平台控制台' })).toHaveCount(0)

  // When：选择修改密码入口。
  await page.getByRole('menuitem', { name: '修改密码' }).click()

  // Then：进入与企业用户一致的独立密码修改页面。
  await expect(page).toHaveURL(/\/platform\/account#password-settings$/)
  await expect(page.locator('#password-settings')).toBeVisible()
  await expect(page.getByLabel('当前密码')).toBeVisible()
  await expect(page.getByLabel('新密码', { exact: true })).toBeVisible()
  await expect(page.getByLabel('确认新密码')).toBeVisible()
  await expect(page.getByText('多因素认证（TOTP）')).toHaveCount(0)

  // When：再次打开账户菜单并执行退出登录。
  await page.getByRole('button', { name: '用户账户菜单' }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()

  // Then：调用平台注销接口并返回平台登录页。
  await expect(page).toHaveURL(/\/platform\/login$/)
})

test('企业用户账户菜单仅提供修改密码和真实注销', async ({ page }) => {
  // Given：当前浏览器持有有效的企业用户会话。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ userId: 'tenant-user-1', username: 'tenant.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/auth/logout', route => route.fulfill({ status: 204 }))
  await page.goto('/workspace')

  // When：打开右上角账户菜单。
  await page.getByRole('button', { name: '用户账户菜单' }).click()

  // Then：显示用户名，不额外显示“企业用户”身份标签。
  await expect(page.getByText('tenant.admin', { exact: true })).toBeVisible()
  await expect(page.getByText('企业用户', { exact: true })).toHaveCount(0)

  // When：点击账户菜单以外的工作区区域。
  await page.locator('.workspace-main').click({ position: { x: 8, y: 8 } })

  // Then：账户菜单关闭。
  await expect(page.getByRole('menu', { name: '用户账户菜单' })).toHaveCount(0)

  // When：重新打开账户菜单。
  await page.getByRole('button', { name: '用户账户菜单' }).click()

  // Then：企业信息可见，菜单仅保留修改密码和退出登录，且不显示“企业用户”字样。
  await expect(page.getByText('企业：demo')).toBeVisible()
  await expect(page.getByText('企业用户', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '修改密码' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '账户与安全' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '平台控制台' })).toHaveCount(0)

  // When：进入修改密码页面。
  await page.getByRole('menuitem', { name: '修改密码' }).click()

  // Then：页面只显示密码修改，不再显示个人资料卡片。
  await expect(page).toHaveURL(/\/tenant\/account#password-settings$/)
  await expect(page.getByRole('heading', { name: '个人资料' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '修改密码' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' }).getByText('修改密码')).toBeVisible()

  // When：打开账户菜单并执行退出登录。
  await page.getByRole('button', { name: '用户账户菜单' }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()

  // Then：调用企业注销接口并返回企业登录页。
  await expect(page).toHaveURL(/\/tenant\/login$/)
})


test('界面字号、三级菜单和页面标题保持精简', async ({ page }) => {
  // Given 用户选择展开导航，以便检查完整一级菜单及其排版
  await page.addInitScript(() => window.localStorage.setItem('ztx-nav-collapsed', 'false'))
  await page.goto('/workspace')

  // Then 常规字号为 13px，一级模块名称比二级菜单更醒目
  const typography = await page.evaluate(() => ({
    body: getComputedStyle(document.body).fontSize,
    module: getComputedStyle(document.querySelector('.module-entry')!).fontSize,
    category: getComputedStyle(document.querySelector('.category-entry')!).fontSize,
  }))
  expect(typography.body).toBe('13px')
  expect(typography.module).toBe('16px')
  expect(typography.category).toBe('14px')

  // When 展开一级和二级菜单
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await category.click()
  else await category.hover()

  // Then 三级菜单不显示标题、说明文字和四级菜单箭头
  const flyout = page.locator('.feature-flyout')
  await expect(flyout.locator('.flyout-heading')).toHaveCount(0)
  await expect(flyout.locator('.feature-entry small')).toHaveCount(0)
  await expect(flyout.locator('.feature-entry svg')).toHaveCount(0)
  await expect(flyout.getByRole('menuitem', { name: 'DocType 管理' })).toBeVisible()
  await expect(page.locator('.home-page .eyebrow')).toHaveCount(0)
})

test('折叠导航下二级与三级弹窗左右分离', async ({ page }, testInfo) => {
  // Given 用户从展开状态手动折叠导航栏，再检查二级与三级弹窗关系
  await page.addInitScript(() => window.localStorage.setItem('ztx-nav-collapsed', 'false'))
  await page.goto('/workspace')
  await page.getByRole('button', { name: '折叠导航栏' }).click()
  await page.getByRole('button', { name: '管理中心', exact: true }).click()

  // When 打开二级菜单“低代码开发”
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await category.click()
  else await category.hover()
  const feature = page.locator('.feature-flyout')
  await expect(feature).toBeVisible()

  // Then 三级弹窗位于二级弹窗右侧，两个弹窗保持独立可操作
  await expect.poll(async () => {
    const current = await page.evaluate(() => {
      const category = document.querySelector('.collapsed-category-popover')!.getBoundingClientRect()
      const flyout = document.querySelector('.feature-flyout')!.getBoundingClientRect()
      return flyout.left - category.right
    })
    return current
  }).toBeGreaterThanOrEqual(-1)
  await expect(feature.getByRole('menuitem', { name: 'DocType 管理' })).toBeVisible()

  // Then 桌面正式验收视口中，二级 / 三级菜单完整位于视口内，并高于表格 sticky 层级。
  if (testInfo.project.name === 'chromium') {
    const navBounds = await Promise.all([
      page.locator('.collapsed-category-popover').boundingBox(),
      feature.boundingBox(),
    ])
    const navViewport = page.viewportSize()
    const navLayers = await Promise.all([
      page.locator('.collapsed-category-popover').evaluate(element => Number(getComputedStyle(element).zIndex)),
      feature.evaluate(element => Number(getComputedStyle(element).zIndex)),
    ])
    for (const bounds of navBounds) {
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.y).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(navViewport!.width)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(navViewport!.height)
    }
    expect(navLayers.every(layer => layer > 10)).toBe(true)
  }
})


test('工作区内容区按统一字号令牌呈现层级', async ({ page }) => {
  // Given 用户进入工作台内容区
  await page.goto('/workspace')
  await expect(page.getByTestId('quick-panel')).toBeVisible()

  // Then 根字号令牌与正文、辅助说明、区块标题和页面标题保持一致
  const contentTypography = await page.evaluate(() => {
    const measure = (selector: string) => {
      const element = document.querySelector(selector)
      if (!(element instanceof HTMLElement)) throw new Error(`未找到字号验收元素：${selector}`)
      const style = getComputedStyle(element)
      return {
        fontSize: style.fontSize,
        lineHeightRatio: Number((parseFloat(style.lineHeight) / parseFloat(style.fontSize)).toFixed(2)),
        fontWeight: style.fontWeight,
      }
    }
    return {
      bodyToken: getComputedStyle(document.documentElement).getPropertyValue('--ztx-font-size-body').trim(),
      kpiToken: getComputedStyle(document.documentElement).getPropertyValue('--ztx-font-size-kpi').trim(),
      kpiValue: measure('[data-testid="workspace-kpi-value"]').fontSize,
      captionToken: getComputedStyle(document.documentElement).getPropertyValue('--ztx-font-size-caption').trim(),
      sectionToken: getComputedStyle(document.documentElement).getPropertyValue('--ztx-font-size-section-title').trim(),
      pageToken: getComputedStyle(document.documentElement).getPropertyValue('--ztx-font-size-page-title').trim(),
      quickTitle: measure('[data-testid="quick-link-title"]'),
      quickDescription: measure('[data-testid="quick-link-description"]'),
      sectionTitle: measure('[data-testid="section-title"]'),
      recentTitle: measure('[data-testid="recent-title"]'),
    }
  })
  expect(contentTypography).toEqual({
    bodyToken: '13px',
    kpiToken: '20px',
    kpiValue: '20px',
    captionToken: '12px',
    sectionToken: '16px',
    pageToken: '22px',
    quickTitle: { fontSize: '13px', lineHeightRatio: 1.5, fontWeight: '600' },
    quickDescription: { fontSize: '12px', lineHeightRatio: 1.4, fontWeight: '400' },
    sectionTitle: { fontSize: '16px', lineHeightRatio: 1.35, fontWeight: '600' },
    recentTitle: { fontSize: '13px', lineHeightRatio: 1.5, fontWeight: '600' },
  })
})


test('精简后的平台管理员登录页使用统一字号令牌', async ({ page }) => {
  // Given 用户打开平台管理员登录页，平台尚未初始化且请求来自本机
  await page.route('**/api/v1/platform/auth/status', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ initialized: false, canInitialize: true, mfaEnabled: false }),
  }))
  await page.goto('/platform/login')
  await expect(page.getByTestId('auth-form')).toBeVisible()

  // Then 页面标题、表单标签、输入框和按钮使用统一字号
  const typography = await page.evaluate(() => {
    const measure = (selector: string) => {
      const style = getComputedStyle(document.querySelector(selector)!)
      return {
        fontSize: style.fontSize,
        lineHeightRatio: Number((parseFloat(style.lineHeight) / parseFloat(style.fontSize)).toFixed(2)),
      }
    }
    return {
      title: measure('[data-testid="auth-heading"] h1'),
      label: measure('[data-testid="auth-form"] label'),
      input: measure('[data-testid="auth-form"] input'),
      submit: measure('[data-testid="auth-form"] button[type="submit"]'),
    }
  })
  expect(typography).toEqual({
    title: { fontSize: '22px', lineHeightRatio: 1.3 },
    label: { fontSize: '13px', lineHeightRatio: 1.5 },
    input: { fontSize: '13px', lineHeightRatio: 1.5 },
    submit: { fontSize: '13px', lineHeightRatio: 1.5 },
  })
})


test('切换工作区标签保留未保存修改，关闭标签页时明确确认', async ({ page }) => {
  // Given 当前 Runtime 的采购订单 Metadata 与已存在单据
  const documentId = '7b9f5b9e-10c8-4f10-9e42-2c2f8a1c91d2'
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    label: '元数据单据',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link', target: 'Supplier' },
      { name: 'order_date', label: '采购日期', type: 'Date' },
      { name: 'status', label: '状态', type: 'Select', dictionary: 'purchase_order_status' },
    ],
    views: { form: { sections: [{ label: '基本信息', fields: ['supplier', 'order_date', 'status'] }], statusField: 'status', editableValues: ['Draft'] } },
  }
  const original = {
    id: documentId,
    version: 1,
    status: 'Draft',
    supplier: 'SUP-001',
    order_date: '2026-12-01',
  }
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/references/Supplier**', route => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('id') !== 'SUP-001') return route.continue()
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'SUP-001', label: 'SUP-001' }),
    })
  })
  let documentFetches = 0
  await page.route(`**/api/v1/documents/purchase_order/${documentId}`, route => {
    documentFetches++
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(original),
    })
  })
  await page.goto(`/developer/documents/purchase_order/${documentId}`)
  await expect(page.locator('#doc-supplier')).toHaveText('SUP-001')
  await expectCurrentNavigation(page, '采购管理', '日常业务')
  const statusSelect = page.getByRole('textbox', { name: '状态', exact: true })
  await expect(statusSelect).toContainText('未审核')
  await expect(statusSelect).toHaveAttribute('id', 'doc-status')
  await expect(statusSelect).toHaveAttribute('aria-readonly', 'true')
  await expect(statusSelect).not.toBeDisabled()
  const statusFormValue = page.locator('select[name="status"]')
  await expect(statusFormValue).toHaveValue('Draft')
  await expect(statusFormValue).toBeDisabled()
  const statusSelectStyle = await statusSelect.evaluate(element => ({
    height: getComputedStyle(element).height,
    fontSize: getComputedStyle(element).fontSize,
    borderRadius: getComputedStyle(element).borderRadius,
  }))
  expect(statusSelectStyle).toEqual({
    height: await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches ? '40px' : '32px'),
    fontSize: '13px',
    borderRadius: '4px',
  })

  // Given 工作区标签的关闭控件是独立原生按钮，不嵌套在标签按钮内部。
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await page.getByTestId('document-edit').click()
  await page.locator('#doc-supplier').fill('SUP-EDITED')
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  const documentTab = tabs.locator('button.workspace-tab').filter({ hasText: '元数据单据' })
  const closeDocumentTab = tabs.getByLabel(/关闭 元数据单据/)
  await expect(documentTab.locator('button')).toHaveCount(0)
  await expect(closeDocumentTab).toHaveAttribute('type', 'button')
  await tabs.evaluate(element => { element.scrollLeft = 0 })

  // When 用户切换到工作台标签，Then 不提示放弃，原表单保持为未保存状态。
  await tabs.getByRole('button', { name: /工作台/ }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expectCurrentNavigation(page, '工作台', '我的工作')
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toHaveCount(0)
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 用户通过左侧导航进入其他功能，Then 同样不提示放弃，未保存状态继续保留。
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  await page.getByRole('button', { name: '低代码开发', exact: true }).click()
  await page.getByRole('menuitem', { name: /表单设计器/ }).click()
  await expect(page.getByTestId('placeholder-state')).toHaveText('该功能尚未开放')
  await expectCurrentNavigation(page, '管理中心', '低代码开发')
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toHaveCount(0)
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 从其他功能返回原表单，Then 编辑值保持不变。
  await documentTab.click()
  await expect(page.locator('#doc-supplier')).toHaveValue('SUP-EDITED')
  await expectCurrentNavigation(page, '采购管理', '日常业务')
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 用户从其他功能关闭一个仍有未保存修改的非活动标签，Then 必须明确确认。
  await closeDocumentTab.click()
  const inactiveCloseDialog = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await expect(inactiveCloseDialog).toBeVisible()
  await inactiveCloseDialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(inactiveCloseDialog).toBeHidden()

  // When 用户重新激活原表单，Then 主字段修改仍保留，不重新读取服务端值覆盖编辑。
  await documentTab.click()
  await expect(page).toHaveURL(`/developer/documents/purchase_order/${documentId}`)
  await expect(page.locator('#doc-supplier')).toHaveValue('SUP-EDITED')
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 用户关闭当前活动表单标签，Then 仍需明确确认放弃修改。
  await closeDocumentTab.click()
  const activeCloseDialog = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await expect(activeCloseDialog).toBeVisible()
  const dialogBounds = await activeCloseDialog.boundingBox()
  const dialogViewport = page.viewportSize()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(dialogViewport!.width)
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(dialogViewport!.height)
  await page.keyboard.press('Escape')

  // Then Escape 取消关闭并保留当前编辑内容。
  await expect(activeCloseDialog).toBeHidden()
  await expect(page).toHaveURL(`/developer/documents/purchase_order/${documentId}`)
  await expect(page.locator('#doc-supplier')).toHaveValue('SUP-EDITED')

  // When 用户再次关闭并明确选择放弃修改。
  await closeDocumentTab.click()
  const confirmCloseDialog = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await expect(confirmCloseDialog).toBeVisible()
  await confirmCloseDialog.getByRole('button', { name: '放弃修改' }).click()

  // Then 标签被关闭，工作区返回工作台，未保存标记消失。
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(tabs.locator('button.workspace-tab').filter({ hasText: '元数据单据' })).toHaveCount(0)
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 用户通过浏览器历史重新打开刚才明确放弃的单据，Then 表单必须重新读取服务端原值。
  await page.goBack()
  await expect(page).toHaveURL(`/developer/documents/purchase_order/${documentId}`)
  await expect(page.locator('#doc-supplier')).toHaveText('SUP-001')
  expect(documentFetches).toBe(2)
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)
})


test('通用表单只允许 Metadata 指定的状态进入编辑模式', async ({ page }) => {
  // Given 普通 DocType 声明 Draft 是唯一可编辑状态，现有记录处于 Open。
  const documentId = '8c6f4a81-4c03-4f36-9e1a-0a2f0ce9341a'
  const metadata = {
    doctype: 'Status Test',
    name: 'status_test',
    label: '状态测试',
    version: 1,
    fields: [
      { name: 'subject', label: '主题', type: 'Text' },
      { name: 'status', label: '状态', type: 'Select', dictionary: 'purchase_order_status' },
    ],
    views: {
      form: {
        sections: [{ label: '基本信息', fields: ['subject', 'status'] }],
        statusField: 'status',
        editableValues: ['Draft'],
      },
    },
  }
  await page.route('**/api/v1/metadata/status_test', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/number-rules', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [] }),
  }))
  await page.route(`**/api/v1/documents/status_test/${documentId}`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: documentId, version: 1, subject: '状态不可编辑测试', status: 'Open' }),
  }))

  // When 打开 Open 状态记录。
  await page.goto(`/developer/documents/status_test/${documentId}`)
  const form = page.getByTestId('document-form')
  const statusValue = form.getByRole('textbox', { name: '状态', exact: true })
  await expect(statusValue).toContainText('打开')
  await expect(statusValue).toHaveAttribute('aria-readonly', 'true')

  // Then 通用 FormView 保留统一编辑入口，但当前状态不可编辑时必须禁用。
  await expect(form.getByTestId('document-edit')).toBeDisabled()
  await expect(form.locator('#doc-subject')).toHaveAttribute('aria-readonly', 'true')
  await expect(form.locator('#doc-subject')).toContainText('状态不可编辑测试')
})


test('未配置的报表显示紧凑且诚实的配置空状态', async ({ page }, testInfo) => {
  // Given 用户打开一个尚未配置数据集的报表 Tab。
  await page.goto('/reports/inventory-summary')

  // When 报表视图渲染。
  const report = page.getByTestId('report-view')

  // Then 页面明确说明尚未配置，不伪造独立查询控件、KPI 或结果表格。
  await expect(report).toBeVisible()
  await expect(report.getByRole('heading', { name: '报表详情', exact: true })).toBeVisible()
  await expect(report.getByText('报表尚未配置')).toBeVisible()
  await expect(report.getByText('查询参数', { exact: true })).toBeVisible()
  await expect(report.getByText('关键指标', { exact: true })).toBeVisible()
  await expect(report.getByText('图表定义', { exact: true })).toBeVisible()
  await expect(report.getByText('结果字段', { exact: true })).toBeVisible()
  await expect(report.getByRole('button', { name: '导出报表' })).toBeDisabled()
  if (testInfo.project.name === 'chromium') {
    await page.screenshot({ path: 'artifacts/frontend-visual-captures/report-view-desktop.png', fullPage: true })
  }
})


test('本地 Inter 字体真实加载且工作台数字使用等宽数字对齐', async ({ page }) => {
  // Given 用户打开工作台，页面声明使用本地 Inter 字体资源。
  await page.goto('/workspace')
  await expect(page.getByTestId('workspace-kpi-value').first()).toBeVisible()

  // When 浏览器实际加载字体并检查关键数字控件的计算样式。
  const typography = await page.evaluate(async () => {
    await document.fonts.load('400 13px Inter', 'ZTX 0123456789')
    await document.fonts.ready
    const face = [...document.fonts].find(item => item.family.replaceAll('"', '') === 'Inter')
    const resource = performance.getEntriesByType('resource')
      .find(item => item.name.includes('/fonts/InterVariable.woff2'))
    const metric = document.querySelector<HTMLElement>('[data-testid="workspace-kpi-value"]')
    const amount = document.querySelector<HTMLElement>('[data-testid="recent-business"] tbody tr td:nth-child(5)')
    return {
      faceStatus: face?.status,
      fontCheck: document.fonts.check('400 13px Inter', 'ZTX 0123456789'),
      fontFamily: metric ? getComputedStyle(metric).fontFamily : '',
      metricNumeric: metric ? getComputedStyle(metric).fontVariantNumeric : '',
      amountAlign: amount ? getComputedStyle(amount).textAlign : '',
      amountNumeric: amount ? getComputedStyle(amount).fontVariantNumeric : '',
      fontResource: resource?.name ?? '',
    }
  })

  // Then 验证字体文件已由浏览器加载，而不是仅检查 CSS 源码中的 font-family 声明。
  expect(typography.faceStatus).toBe('loaded')
  expect(typography.fontCheck).toBe(true)
  expect(typography.fontFamily).toContain('Inter')
  expect(typography.fontResource).toContain('/fonts/InterVariable.woff2')

  // Then KPI 和金额列采用 tabular numbers，金额列与表头保持右对齐。
  expect(typography.metricNumeric).toContain('tabular-nums')
  expect(typography.amountNumeric).toContain('tabular-nums')
  expect(typography.amountAlign).toBe('right')
})


test('工作区标签激活态克制且导航入口悬停过渡一致', async ({ page }) => {
  // Given 用户进入工作区并查看当前活动标签。
  await page.goto('/workspace')
  const activeTab = page.locator('.workspace-tab.is-active')
  await expect(activeTab).toBeVisible()

  // When 检查激活标签的边框与字体样式。
  const tabStyle = await activeTab.evaluate(element => ({
    bottomWidth: getComputedStyle(element).borderBottomWidth,
    leftWidth: getComputedStyle(element).borderLeftWidth,
    rightWidth: getComputedStyle(element).borderRightWidth,
    fontWeight: getComputedStyle(element).fontWeight,
  }))
  // Then 仅保留底部强调线，不再叠加左右边框与过重字重。
  expect(tabStyle).toEqual({ bottomWidth: '2px', leftWidth: '0px', rightWidth: '0px', fontWeight: '500' })

  // When 展开三级菜单并比较一级入口与三级入口的 hover 过渡。
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  const category = page.getByRole('button', { name: '低代码开发', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await category.click()
  else await category.hover()
  const feature = page.locator('.feature-flyout .feature-entry').first()
  await expect(feature).toBeVisible()
  const transitions = await Promise.all([
    page.locator('.module-entry').first().evaluate(element => getComputedStyle(element).transitionProperty),
    feature.evaluate(element => getComputedStyle(element).transitionProperty),
  ])
  // Then 两类导航入口均提供颜色过渡，避免只有模块入口具有 hover 动效。
  expect(transitions[0]).toContain('color')
  expect(transitions[1]).toContain('color')
})


test('工作台与报表使用语义化宽内容档位', async ({ page }) => {
  // Given 主题定义标准与宽内容两档宽度 Token。
  await page.goto('/workspace')
  const workspace = page.getByTestId('workspace-home')
  await expect(workspace).toBeVisible()

  // When 检查工作台和报表容器的实际计算宽度。
  const workspaceMaxWidth = await workspace.evaluate(element => getComputedStyle(element).maxWidth)
  await page.goto('/reports/inventory-summary')
  const report = page.getByTestId('report-view')
  await expect(report).toBeVisible()
  const reportMaxWidth = await report.evaluate(element => getComputedStyle(element).maxWidth)
  const contentTokens = await page.evaluate(() => ({
    standard: getComputedStyle(document.documentElement).getPropertyValue('--ztx-content-max-width').trim(),
    wide: getComputedStyle(document.documentElement).getPropertyValue('--ztx-content-wide-max-width').trim(),
  }))

  // Then 两个宽内容页面都使用 1440px 语义档，标准内容 Token 保持 1180px。
  expect(workspaceMaxWidth).toBe('1440px')
  expect(reportMaxWidth).toBe('1440px')
  expect(contentTokens).toEqual({ standard: '1180px', wide: '1440px' })
})


test('标签页右键菜单可按当前标签位置批量管理', async ({ page }) => {
  // Given 用户在 Pad 竖屏连续打开采购、销售、库存和生产页面，形成多个工作区标签。
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/workspace')
  const openFeature = async (module: string, category: string, feature: RegExp) => {
    await page.getByRole('button', { name: module, exact: true }).click()
    await page.getByRole('button', { name: category, exact: true }).click()
    await page.getByRole('menuitem', { name: feature }).click()
  }
  await openFeature('采购管理', '日常业务', /采购订单/)
  await openFeature('采购管理', '基础档案', /供应商档案/)
  await openFeature('销售管理', '日常业务', /销售订单/)
  await openFeature('库存管理', '日常业务', /其他入库/)
  await openFeature('生产管理', '生产业务', /生产工单/)

  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(6)
  // Then 标签仍然只有一行；六个标签在 Pad 竖屏应真实发生横向溢出。
  await expect.poll(() => tabs.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  // Then 最新激活标签自动进入可视区域。
  await expect.poll(() => tabs.evaluate(element => {
    const active = element.querySelector<HTMLElement>('.workspace-tab[aria-current="page"]')
    if (!active) return false
    const viewport = element.getBoundingClientRect()
    const bounds = active.getBoundingClientRect()
    return bounds.left >= viewport.left - 1 && bounds.right <= viewport.right + 1
  })).toBe(true)

  // Given 标签栏已真实溢出，When 点击右侧叠层图标，Then 仍可集中查看、切换和单独关闭已打开的页面。
  const overviewButton = page.getByRole('button', { name: '已打开的标签，6 个' })
  await expect(overviewButton).toBeVisible()
  await expect(overviewButton.locator('[data-testid="workspace-tab-count"]')).toHaveText('6')
  await overviewButton.click()
  const overview = page.getByTestId('workspace-tab-overview')
  await expect(overview).toBeVisible()
  await expect(overview.getByRole('menuitem')).toHaveCount(6)
  await overview.getByRole('menuitem', { name: /销售订单/ }).click()
  await expect(tabs.locator('.workspace-tab[aria-current="page"]')).toContainText('销售订单')

  const openTabMenu = async (title: string) => {
    const tab = tabs.locator('.workspace-tab-item').filter({ hasText: title })
    await tab.scrollIntoViewIfNeeded()
    await tab.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: title + ' 标签操作' })
    await expect(menu).toBeVisible()
    return menu
  }

  // When 用户在销售订单标签上右键，Then 菜单以该标签为参照展示关闭操作。
  let menu = await openTabMenu('销售订单')
  await expect(menu.getByRole('menuitem', { name: '关闭当前标签' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: '关闭左侧标签' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: '关闭右侧标签' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: '关闭其他标签' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: '关闭全部标签' })).toBeEnabled()

  // Given 右键菜单使用 Portal 挂载到 body，When 与 DataGrid sticky header 比较，Then 菜单层级应高于表头且不受顶栏层叠上下文限制。
  const menuLayer = await menu.evaluate(element => ({
    inBody: document.body.contains(element),
    zIndex: Number(getComputedStyle(element).zIndex),
  }))
  expect(menuLayer.inBody).toBe(true)
  expect(menuLayer.zIndex).toBeGreaterThan(40)

  // When 选择关闭左侧标签，Then 只关闭销售订单左边的采购订单和供应商，固定工作台不受影响。
  await menu.getByRole('menuitem', { name: '关闭左侧标签' }).click()
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(4)
  await expect(tabs.locator('.workspace-tab').filter({ hasText: '销售订单' })).toBeVisible()

  // When 再次在销售订单标签上右键并关闭右侧，Then 仅移除右边的库存和生产页面。
  menu = await openTabMenu('销售订单')
  await menu.getByRole('menuitem', { name: '关闭右侧标签' }).click()
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(2)

  // Given 用户重新打开其他业务页面，When 在销售订单标签上执行关闭其他，Then 以右键目标标签为参照保留它。
  await openFeature('采购管理', '日常业务', /采购订单/)
  await openFeature('采购管理', '基础档案', /供应商档案/)
  menu = await openTabMenu('销售订单')
  await menu.getByRole('menuitem', { name: '关闭其他标签' }).click()
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(2)
  await expect(tabs.locator('.workspace-tab').filter({ hasText: '销售订单' })).toBeVisible()

  // Given 又打开了额外页面，When 在目标标签菜单选择关闭全部，Then 只保留不可关闭的默认工作台。
  await openFeature('采购管理', '日常业务', /采购订单/)
  await openFeature('采购管理', '基础档案', /供应商档案/)
  menu = await openTabMenu('销售订单')
  await menu.getByRole('menuitem', { name: '关闭全部标签' }).click()
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(1)
  await expect(tabs.locator('.workspace-tab').filter({ hasText: '工作台' })).toBeVisible()
})

test('浏览器真实刷新后恢复已打开的标签和当前页面', async ({ page }) => {
  // Given 用户在工作区依次打开采购订单和供应商档案两个页面。
  // Given 本用例不依赖真实后端；Metadata 与列表 API 必须返回成功，才能验证标签显示名称与刷新恢复。
  await page.route('**/api/v1/metadata/*', route => {
    const doctype = new URL(route.request().url()).pathname.split('/').at(-1) ?? ''
    const metadata = {
      doctype,
      label: doctype === 'supplier' ? '供应商档案' : '采购订单',
      fields: [],
      views: {
        list: { fields: [], filters: [], sort: [], quickFilters: [] },
        form: { sections: [] },
      },
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ valid: true, metadata, version: 1 }),
    })
  })
  await page.route('**/api/v1/documents/*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }),
  }))
  await page.goto('/workspace')
  const openFeature = async (module: string, category: string, feature: RegExp) => {
    await page.getByRole('button', { name: module, exact: true }).click()
    await page.getByRole('button', { name: category, exact: true }).click()
    await page.getByRole('menuitem', { name: feature }).click()
  }
  await openFeature('采购管理', '日常业务', /采购订单/)
  await openFeature('采购管理', '基础档案', /供应商档案/)

  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(3)
  await expect(tabs.locator('.workspace-tab[aria-current="page"]')).toContainText('供应商档案')
  const persisted = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem('ztx:workspace-session:v1')
    return raw ? JSON.parse(raw) as {
      tenantTabs: Array<{ path: string }>
      tenantActivePath: string
    } : null
  })
  // Then 刷新之前先确认标签及当前路由已经写入同一个会话存储，避免刷新后丢失时无法定位写入阶段。
  expect(persisted?.tenantTabs.map(tab => tab.path)).toContain('/developer/lists/purchase_order')
  expect(persisted?.tenantTabs.map(tab => tab.path)).toContain('/developer/lists/supplier')
  expect(persisted?.tenantActivePath).toBe('/developer/lists/supplier')

  // When 用户直接刷新当前浏览器页面，Then 原标签列表与当前激活页面都必须恢复。
  await page.reload()
  await expect.poll(() => page.url()).toContain('/developer/lists/supplier')
  await expect(tabs.locator('.workspace-tab-item')).toHaveCount(3)
  await expect(tabs.locator('.workspace-tab').filter({ hasText: '采购订单' })).toBeVisible()
  await expect(tabs.locator('.workspace-tab').filter({ hasText: '供应商档案' })).toBeVisible()
  await expect(tabs.locator('.workspace-tab[aria-current="page"]')).toContainText('供应商档案')
})

test('导航菜单浮层始终高于 DataGrid 冻结表头', async ({ page }) => {
  // Given 用户在采购订单列表，页面已有可见的冻结行号表头。
  await page.goto('/developer/lists/purchase_order')
  const grid = page.getByTestId('data-grid-scroll-region')
  await expect(grid).toBeVisible()
  const numberHeader = grid.locator('thead th[aria-label="行号"]')
  await expect(numberHeader).toBeVisible()

  // When 用户展开采购管理的三级菜单，Then 菜单应进入全局浮层层级，高于所有冻结表头。
  await page.getByRole('button', { name: '采购管理', exact: true }).click()
  const category = page.getByRole('button', { name: '日常业务', exact: true })
  if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) await category.click()
  else await category.hover()
  const flyout = page.locator('.feature-flyout')
  await expect(flyout).toBeVisible()
  const layers = await page.evaluate(() => ({
    flyout: Number(getComputedStyle(document.querySelector('.feature-flyout')!).zIndex),
    rowNumberHeader: Number(getComputedStyle(document.querySelector('thead th[aria-label="行号"]')!).zIndex),
    selectionHeader: Number(getComputedStyle(document.querySelector('thead th:nth-child(2)')!).zIndex),
  }))
  expect(layers.flyout).toBeGreaterThan(layers.rowNumberHeader)
  expect(layers.flyout).toBeGreaterThan(layers.selectionHeader)
})

test('全屏通过浏览器 Fullscreen API 隐藏浏览器界面，并可从页面或 Escape 退出', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', '浏览器全屏 API 的真实状态仅在桌面 Chromium 项目验收')
  // Given 用户处于正常浏览器窗口，Then 全屏入口应可用且尚未进入 Fullscreen API 状态。
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/workspace')
  const enterFullscreen = page.getByRole('button', { name: '全屏' })
  await expect(enterFullscreen).toBeVisible()
  expect(await page.evaluate(() => document.fullscreenEnabled)).toBe(true)
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true)

  // When 用户点击全屏，Then 整个文档进入浏览器全屏，而不是只改变 ZTX 内容区布局。
  await enterFullscreen.click()
  const exitFullscreen = page.getByRole('button', { name: '退出全屏' })
  await expect(exitFullscreen).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)

  // When 用户按 Escape，Then 浏览器退出全屏，按钮状态同步恢复。
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(enterFullscreen).toBeVisible()

  // When 用户再次点击并从 ZTX 按钮退出，Then 仍可正常进入和退出全屏。
  await enterFullscreen.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
  await page.getByRole('button', { name: '退出全屏' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(enterFullscreen).toBeVisible()
})

test('Pad 全屏入口通过 Fullscreen API 工作且退出后工作区仍可用', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'chromium', '该用例只验证 Pad 横屏和竖屏项目')
  // Given 用户在 Pad 横屏或竖屏打开工作区，全屏状态尚未开启。
  await page.goto('/workspace')
  const viewport = page.viewportSize()
  expect(viewport).not.toBeNull()
  expect([768, 1180]).toContain(viewport!.width)

  const enterFullscreen = page.getByRole('button', { name: '全屏' })
  await expect(enterFullscreen).toBeVisible()
  expect(await page.evaluate(() => document.fullscreenEnabled)).toBe(true)
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true)

  // When 用户进入全屏，Then 必须是真实 Fullscreen API 状态，不能只改变页面容器高度。
  await enterFullscreen.click()
  const exitFullscreen = page.getByRole('button', { name: '退出全屏' })
  await expect(exitFullscreen).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)

  // Then Pad 工作区标签和内容仍然显示且处于可交互视口内。
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const workspaceMain = page.locator('.workspace-main')
  await expect(workspaceTabs).toBeVisible()
  await expect(workspaceMain).toBeVisible()
  const layout = await page.evaluate(() => {
    const tabs = document.querySelector('[aria-label="工作区标签"]')!.getBoundingClientRect()
    const main = document.querySelector('.workspace-main')!.getBoundingClientRect()
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      tabs: { left: tabs.left, right: tabs.right, top: tabs.top, bottom: tabs.bottom },
      main: { left: main.left, right: main.right, top: main.top, bottom: main.bottom },
    }
  })
  expect(layout.tabs.left).toBeGreaterThanOrEqual(-1)
  expect(layout.tabs.right).toBeLessThanOrEqual(layout.width + 1)
  expect(layout.tabs.top).toBeGreaterThanOrEqual(-1)
  expect(layout.main.left).toBeGreaterThanOrEqual(-1)
  expect(layout.main.right).toBeLessThanOrEqual(layout.width + 1)
  expect(layout.main.top).toBeLessThan(layout.height)

  // When 用户通过 ZTX 全屏按钮退出，Then Fullscreen API 关闭并恢复入口。
  await exitFullscreen.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(enterFullscreen).toBeVisible()

  // When 用户再次进入全屏并按 Escape，Then Pad 也能从浏览器级快捷方式退出。
  await enterFullscreen.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(enterFullscreen).toBeVisible()
  await expect(workspaceTabs).toBeVisible()
  await expect(workspaceMain).toBeVisible()
})
