import { expect, test } from '@playwright/test'

// 场景：原生按钮保留焦点兜底，已有组件或 Tailwind 焦点样式的按钮不叠加第二圈。
test('按钮焦点兜底不覆盖或叠加已有焦点样式', async ({ page }) => {
  await page.goto('/__test/controls')

  const nativeButton = page.getByRole('button', { name: '原生按钮焦点兜底' })
  const utilityButton = page.getByRole('button', { name: 'Tailwind 焦点按钮' })
  const componentButton = page.getByRole('button', { name: '组件焦点按钮' })

  // Given 页面焦点顺序由工作区壳层管理，不假设测试夹具是第一个 Tab 停靠点。
  // When 先定位目标，再通过 Tab / Shift+Tab 真实键盘往返，确保浏览器进入键盘焦点可见状态。
  async function focusWithKeyboardModality(target: typeof nativeButton) {
    await target.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(target).toBeFocused()
  }
  await focusWithKeyboardModality(nativeButton)
  // Then 无自带焦点样式的原生按钮获得全局键盘焦点兜底。
  await expect.poll(() => nativeButton.evaluate(element => {
    const style = getComputedStyle(element)
    return [style.outlineWidth, style.outlineStyle, style.outlineOffset].join(' ')
  })).toBe('2px solid 2px')

  // When Tab 到带有 Tailwind ring 的按钮。
  await focusWithKeyboardModality(utilityButton)
  await expect(utilityButton).toBeFocused()
  // Then 保留 Tailwind ring，不再叠加全局 outline。
  const utilityFocus = await utilityButton.evaluate(element => {
    const style = getComputedStyle(element)
    return { outlineStyle: style.outlineStyle, boxShadow: style.boxShadow }
  })
  expect(utilityFocus.outlineStyle).toBe('none')
  expect(utilityFocus.boxShadow).not.toBe('none')

  // When Tab 到 ZTX 组件按钮。
  await focusWithKeyboardModality(componentButton)
  await expect(componentButton).toBeFocused()
  // Then 组件自己的柔和焦点样式保留，不额外叠加全局阴影。
  const componentFocus = await componentButton.evaluate(element => {
    const style = getComputedStyle(element)
    return { outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle, boxShadow: style.boxShadow }
  })
  expect(componentFocus.outlineWidth).toBe('2px')
  expect(componentFocus.outlineStyle).toBe('solid')
  expect(componentFocus.boxShadow).toBe('none')
})


test('ZCheckbox 与 ZRadio 保留原生键盘和焦点行为', async ({ page }) => {
  await page.goto('/__test/controls')

  const checkbox = page.getByRole('checkbox', { name: '接受条款' })
  const disabledCheckbox = page.getByRole('checkbox', { name: '禁用复选框' })
  const all = page.getByRole('radio', { name: '全部' })
  const mine = page.getByRole('radio', { name: '仅看我的' })
  const disabledRadio = page.getByRole('radio', { name: '禁用选项' })

  async function expectVisibleFocusRing(control: typeof checkbox) {
    const ring = await control.evaluate(element => {
      const style = getComputedStyle(element)
      return { width: style.outlineWidth, style: style.outlineStyle, offset: style.outlineOffset }
    })
    expect(ring).toEqual({ width: '2px', style: 'solid', offset: '2px' })
  }

  // Given 工作区壳层在页面内容前提供多个全局 Tab 停靠点，单独验证复选框控件的焦点与键盘语义。
  await expect(checkbox).not.toBeChecked()
  await expect(disabledCheckbox).toBeDisabled()
  // When 将键盘焦点置于复选框，再通过真实键盘 Space 操作。
  await checkbox.focus()
  await expect(checkbox).toBeFocused()
  // Then 共享焦点环在真实浏览器中可见，而非只存在于组件 class。
  await expectVisibleFocusRing(checkbox)
  // When 键盘按 Space。
  await page.keyboard.press('Space')
  // Then 原生 checkbox 状态与 Vue 模型同步。
  await expect(checkbox).toBeChecked()
  await expect(page.getByTestId('checkbox-value')).toHaveText('true')

  // Given 单选组有一个已选项和一个禁用选项。
  await expect(all).toBeChecked()
  await expect(disabledRadio).toBeDisabled()
  // When 从复选框按 Tab 进入单选组，再用方向键移动。
  await checkbox.press('Tab')
  await expect(all).toBeFocused()
  await expectVisibleFocusRing(all)
  await page.keyboard.press('ArrowRight')
  // Then 选中项移动到下一可用选项，跳过禁用项。
  await expect(mine).toBeChecked()
  await expect(page.getByTestId('radio-value')).toHaveText('mine')
  await page.keyboard.press('ArrowRight')
  await expect(all).toBeChecked()
  await expect(disabledRadio).not.toBeChecked()
  // When 反向移动。
  await page.keyboard.press('ArrowLeft')
  // Then 方向键仍按组内可用选项循环。
  await expect(mine).toBeChecked()
})


test('ZInput 数字精度、步进、spinner 和触控热区在真实浏览器中生效', async ({ page }, testInfo) => {
  await page.goto('/__test/controls')

  const amount = page.getByRole('spinbutton', { name: '金额' })
  const quantity = page.getByRole('spinbutton', { name: '数量' })
  const weight = page.getByRole('spinbutton', { name: '重量' })

  // Given 金额、自由精度数量和显式启用 spinner 的三位精度重量字段。
  await expect(amount).toHaveAttribute('step', '0.01')
  await expect(quantity).toHaveAttribute('step', 'any')
  await expect(weight).toHaveAttribute('step', '0.001')
  await expect(amount).not.toHaveAttribute('data-show-stepper', 'true')
  await expect(quantity).not.toHaveAttribute('data-show-stepper', 'true')
  await expect(weight).toHaveAttribute('data-show-stepper', 'true')

  // Then 默认数字输入使用 textfield appearance 隐藏 UA spinner，显式启用时保留原生 appearance。
  const numberAppearance = await page.evaluate(() => {
    const hidden = document.querySelector<HTMLInputElement>('[aria-label="金额"]')!
    const visible = document.querySelector<HTMLInputElement>('[aria-label="重量"]')!
    return {
      hidden: getComputedStyle(hidden).appearance,
      visible: getComputedStyle(visible).appearance,
    }
  })
  expect(numberAppearance.hidden).toBe('textfield')
  expect(numberAppearance.visible).not.toBe('textfield')

  // Then Pad 的 coarse pointer 使用更大的触控热区，桌面仍保持紧凑尺寸。
  const isCoarsePointer = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (testInfo.project.name.startsWith('pad-')) expect(isCoarsePointer).toBe(true)
  const amountBox = await amount.boundingBox()
  expect(amountBox).not.toBeNull()
  expect(amountBox!.height).toBeGreaterThanOrEqual(isCoarsePointer ? 40 : 32)

  // When 使用键盘方向键执行浏览器原生步进。
  await amount.fill('12.34')
  await amount.press('ArrowUp')
  await weight.fill('1.234')
  await weight.press('ArrowUp')

  // Then 步进遵守字段精度，并同步到 Vue 表单模型。
  await expect(page.getByTestId('amount-value')).toHaveText('12.35')
  await expect(page.getByTestId('weight-value')).toHaveText('1.235')
})


test('禁用控件统一使用状态 Token 且不整体降低透明度', async ({ page }) => {
  await page.goto('/__test/controls')

  const input = page.getByRole('textbox', { name: '禁用输入框' })
  // Reka UI 的 SelectTrigger 使用 ARIA combobox 语义，而不是 button 角色。
  const select = page.getByRole('combobox', { name: '禁用选择器' })
  const checkbox = page.getByRole('checkbox', { name: '禁用复选框' })
  const radio = page.getByRole('radio', { name: '禁用选项' })

  // Given 输入框、选择器、复选框和单选框均处于原生 disabled 状态。
  await expect(input).toBeDisabled()
  await expect(select).toBeDisabled()
  await expect(checkbox).toBeDisabled()
  await expect(radio).toBeDisabled()

  // When 读取浏览器最终计算样式。
  const styles = await page.evaluate(() => {
    const get = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)!
      const style = getComputedStyle(element)
      return {
        background: style.backgroundColor,
        border: style.borderColor,
        color: style.color,
        opacity: style.opacity,
      }
    }
    const root = getComputedStyle(document.documentElement)
    return {
      input: get('[aria-label="禁用输入框"]'),
      select: get('[aria-label="禁用选择器"]'),
      checkbox: get('[aria-label="禁用复选框"]'),
      radio: get('[aria-label="禁用选项"]'),
      tokens: {
        background: root.getPropertyValue('--ztx-disabled-bg').trim(),
        border: root.getPropertyValue('--ztx-disabled-border').trim(),
        text: root.getPropertyValue('--ztx-disabled-text').trim(),
      },
    }
  })

  // Then 所有控件共享禁用底色和边框色，不通过整体透明度制造灰化。
  for (const control of [styles.input, styles.select, styles.checkbox, styles.radio]) {
    expect(control.opacity).toBe('1')
    expect(control.background).toBe('rgb(240, 235, 227)')
    expect(control.border).toBe('rgb(229, 221, 211)')
  }
  expect(styles.input.color).toBe('rgb(113, 104, 95)')
  expect(styles.select.color).toBe('rgb(113, 104, 95)')
  expect(styles.checkbox.color).toBe('rgb(113, 104, 95)')
  expect(styles.radio.color).toBe('rgb(113, 104, 95)')
})


test('日期、按钮及浏览器细节使用统一禁用与主题 Token', async ({ page }) => {
  await page.goto('/__test/controls')

  // Given 日期、按钮等控件处于禁用状态，页面包含可选中文本和可滚动区域。
  const dateInput = page.getByRole('textbox', { name: '禁用日期' })
  const disabledDateControl = page.locator('[data-ztx-date-control]').filter({ has: dateInput })
  const primaryButton = page.getByRole('button', { name: '禁用主按钮' })
  const iconButton = page.getByRole('button', { name: '禁用图标按钮' })
  await expect(dateInput).toBeDisabled()
  // Then 只读 / 禁用日期控件本身不显示独立日历按钮或清除按钮。
  await expect(disabledDateControl.getByRole('button', { name: /^打开.*日历$/ })).toHaveCount(0)
  await expect(disabledDateControl.getByRole('button', { name: '清除日期' })).toHaveCount(0)
  await expect(primaryButton).toBeDisabled()
  await expect(iconButton).toBeDisabled()

  // When 读取真实浏览器最终计算样式。
  const styles = await page.evaluate(() => {
    const read = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)!
      const style = getComputedStyle(element)
      return { background: style.backgroundColor, border: style.borderColor, borderWidth: style.borderWidth, color: style.color, opacity: style.opacity }
    }
    const selection = getComputedStyle(document.querySelector('[data-testid="selection-sample"]')!, '::selection')
    const scroll = document.querySelector<HTMLElement>('[data-testid="theme-scroll-region"]')!
    return {
      date: read('input[aria-label="禁用日期"]'),
      primary: read('button[aria-label="禁用主按钮"]'),
      icon: read('button[aria-label="禁用图标按钮"]'),
      selection: { color: selection.color, background: selection.backgroundColor },
      scrollbar: {
        width: getComputedStyle(scroll, '::-webkit-scrollbar').width,
        track: getComputedStyle(scroll, '::-webkit-scrollbar-track').backgroundColor,
        thumb: getComputedStyle(scroll, '::-webkit-scrollbar-thumb').backgroundColor,
      },
    }
  })

  // Then 日期输入框与主按钮采用统一 disabled 色彩，图标按钮采用统一禁用图标色，整体不透明。
  for (const control of [styles.date, styles.primary]) {
    expect(control.opacity).toBe('1')
    expect(control.background).toBe('rgb(240, 235, 227)')
    expect(control.color).toBe('rgb(113, 104, 95)')
  }
  expect(styles.date.border).toBe('rgb(229, 221, 211)')
  expect(styles.icon.opacity).toBe('1')
  expect(styles.icon.color).toBe('rgb(113, 104, 95)')

  // Then 文本选中与滚动条使用主题 Token，而不是浏览器默认装饰。
  expect(styles.selection.background).toBe('rgb(234, 219, 201)')
  expect(styles.scrollbar.width).toBe('10px')
  expect(styles.scrollbar.track).toBe('rgb(240, 235, 227)')
  expect(styles.scrollbar.thumb).toBe('rgb(216, 203, 189)')
})


test('ZSelect 在真实浏览器中支持方向键、Space、Tab、Escape 和禁用项', async ({ page }) => {
  await page.goto('/__test/controls')

  // Given 一个有两个可用项和一个禁用项的主题化选择器。
  const trigger = page.getByRole('combobox', { name: '键盘选择器' })
  const nextButton = page.getByRole('button', { name: '选择器之后的按钮' })
  const listbox = page.getByRole('listbox')

  // When 用 ArrowDown 打开列表并用 End 定位最后一个可用项，再按 Enter。
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(listbox).toBeVisible()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  // Then 当前值同步，禁用项不会被选中。
  await expect(page.getByTestId('keyboard-select-value')).toHaveText('second')

  // When 用 ArrowUp 打开列表并用 Home 定位第一个可用项，再按 Enter。
  await trigger.focus()
  await page.keyboard.press('ArrowUp')
  await expect(listbox).toBeVisible()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  // Then 值更新为第一项。
  await expect(page.getByTestId('keyboard-select-value')).toHaveText('first')

  // When 检查禁用选项的真实计算样式。
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  const disabledOption = page.getByRole('option', { name: '禁用项' })
  await expect(disabledOption).toBeVisible()
  await expect(disabledOption).toBeDisabled()
  const disabledOptionStyle = await disabledOption.evaluate(element => ({
    color: getComputedStyle(element).color,
    opacity: getComputedStyle(element).opacity,
  }))
  // Then 禁用项使用统一禁用文字色，透明度保持 1。
  expect(disabledOptionStyle.color).toBe('rgb(113, 104, 95)')
  expect(disabledOptionStyle.opacity).toBe('1')

  // When 用 Escape 关闭列表。
  await page.keyboard.press('Escape')
  // Then 焦点返回触发器。
  await expect(listbox).toBeHidden()
  await expect(trigger).toBeFocused()

  // When 用 Space 打开，再用 Tab 离开选择器。
  await page.keyboard.press('Space')
  await expect(listbox).toBeVisible()
  await page.keyboard.press('Tab')
  // Then 列表关闭且焦点按文档顺序移动到下一个控件。
  await expect(listbox).toBeHidden()
  await expect(nextButton).toBeFocused()

  // When 再次打开列表并按 Shift+Tab。
  await trigger.focus()
  await page.keyboard.press('Space')
  await expect(listbox).toBeVisible()
  await page.keyboard.press('Shift+Tab')
  // Then 列表关闭且焦点移动到触发器之前的可用控件。
  await expect(listbox).toBeHidden()
  await expect(page.getByRole('radio', { name: '仅看我的' })).toBeFocused()
})


test('ZSelect 长列表弹层保持在视口内并支持内部滚动', async ({ page }) => {
  await page.goto('/__test/controls')

  // Given 一个包含 24 个选项的主题化选择器。
  const trigger = page.getByRole('combobox', { name: '长列表选择器' })
  await trigger.click()
  const listbox = page.getByRole('listbox')
  await expect(listbox).toBeVisible()
  const firstOption = page.getByRole('option').first()
  const firstOptionBounds = await firstOption.boundingBox()
  expect(firstOptionBounds).not.toBeNull()
  const coarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  if (coarsePointer) expect(firstOptionBounds!.height).toBeGreaterThanOrEqual(40)

  // Then 选择弹层位于当前桌面 / Pad 视口内，并高于普通页面内容。
  const bounds = await listbox.boundingBox()
  const viewport = page.viewportSize()
  expect(bounds).not.toBeNull()
  expect(viewport).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport!.width)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport!.height)
  const overlayStyle = await listbox.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))
  expect(overlayStyle).toBeGreaterThan(10)
  const scrollport = listbox.locator('[data-ztx-select-scrollport]')
  await expect(scrollport).toBeVisible()
  const scrollStyle = await scrollport.evaluate(element => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }))
  expect(['auto', 'scroll']).toContain(scrollStyle.overflowY)
  expect(scrollStyle.scrollHeight).toBeGreaterThan(scrollStyle.clientHeight)

  // When 用户滚动长列表至底部，Then 列表在自身弹层内滚动，末项可见且未被外层裁切。
  await scrollport.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => scrollport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  const lastOption = page.getByRole('option', { name: '第 24 项', exact: true })
  await expect(lastOption).toBeVisible()
  const lastBounds = await lastOption.boundingBox()
  expect(lastBounds).not.toBeNull()
  expect(lastBounds!.y).toBeGreaterThanOrEqual(bounds!.y)
  expect(lastBounds!.y + lastBounds!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height)
  await lastOption.click()
  await expect(trigger).toContainText('第 24 项')
})

test('ZDatePicker 在真实浏览器中支持日历键盘选择并保持弹层位于视口内', async ({ page }) => {
  await page.goto('/__test/controls')

  // Given 一个已定位到有效日期的主题化日期选择器。
  const calendar = page.locator('[data-ztx-date-calendar]')
  const dateInput = page.locator('input[aria-label="键盘日期"]')
  await expect(dateInput).toHaveAttribute('maxlength', '10')
  const dateControl = page.locator('[data-ztx-date-control]').filter({ has: dateInput })
  const clearTrigger = dateControl.getByRole('button', { name: '清除日期' })
  await expect(dateControl.getByRole('button', { name: /^打开.*日历$/ })).toHaveCount(0)
  const coarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  if (coarsePointer) {
    await expect(clearTrigger).toBeVisible()
    const clearBounds = await clearTrigger.boundingBox()
    expect(clearBounds).not.toBeNull()
    expect(clearBounds!.width).toBeGreaterThanOrEqual(40)
    expect(clearBounds!.height).toBeGreaterThanOrEqual(40)
  } else {
    // Given 桌面输入框存在已填日期，When 鼠标悬停，Then 清除操作出现；移开后隐藏。
    await dateInput.hover()
    await expect(clearTrigger).toHaveCSS('opacity', '1')
    await page.mouse.move(0, 0)
    await expect(clearTrigger).toHaveCSS('opacity', '0')
  }

  // When 日期输入框获得焦点，Then 日历自动打开，不需要单独日历图标。
  await dateInput.focus()
  await expect(calendar).toBeVisible()
  // When 按 Alt + ↓，Then 焦点进入日期网格，后续方向键和 Enter 可完成日期选择。
  await dateInput.press('Alt+ArrowDown')
  // Then 每个日期格和星期标题都达到 40px 触控目标口径。
  const dateCellBounds = await calendar.locator('[data-ztx-date-grid] button[data-date]').first().boundingBox()
  const weekdayBounds = await calendar.locator('[data-ztx-date-grid] span').first().boundingBox()
  expect(dateCellBounds).not.toBeNull()
  expect(weekdayBounds).not.toBeNull()
  expect(dateCellBounds!.width).toBeGreaterThanOrEqual(40)
  expect(dateCellBounds!.height).toBeGreaterThanOrEqual(40)
  expect(weekdayBounds!.height).toBeGreaterThanOrEqual(40)

  // When 读取日历弹层边界，Then 弹层必须完整位于当前桌面 / Pad 视口内。
  const bounds = await calendar.boundingBox()
  const viewport = page.viewportSize()
  expect(bounds).not.toBeNull()
  expect(viewport).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport!.width)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport!.height)

  // When 用户通过 ArrowRight 移动一天并按 Enter 确认。
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')

  // Then 日期值更新为下一天，日历关闭且模型同步。
  await expect(page.getByTestId('keyboard-date-value')).toHaveText('2026-12-17')
  await expect(calendar).toBeHidden()
  await expect(page.locator('input[aria-label="键盘日期"]')).toHaveValue('2026-12-17')
})
