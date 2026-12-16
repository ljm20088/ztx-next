import { expect, test } from '@playwright/test'

test('ZCheckbox 与 ZRadio 保留原生键盘和焦点行为', async ({ page }) => {
  await page.goto('/__test/controls')

  const checkbox = page.getByRole('checkbox', { name: '接受条款' })
  const disabledCheckbox = page.getByRole('checkbox', { name: '禁用复选框' })
  const all = page.getByRole('radio', { name: '全部' })
  const mine = page.getByRole('radio', { name: '仅看我的' })
  const disabledRadio = page.getByRole('radio', { name: '禁用选项' })

  // Given 可操作复选框与禁用复选框。
  await expect(checkbox).not.toBeChecked()
  await expect(disabledCheckbox).toBeDisabled()
  // When 键盘聚焦复选框并按 Space。
  await checkbox.focus()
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

  // Then 默认隐藏 UA spinner，字段显式启用时保留原生 spinner。
  const spinnerDisplay = await page.evaluate(() => {
    const hidden = document.querySelector<HTMLInputElement>('[aria-label="金额"]')!
    const visible = document.querySelector<HTMLInputElement>('[aria-label="重量"]')!
    return {
      hidden: getComputedStyle(hidden, '::-webkit-inner-spin-button').display,
      visible: getComputedStyle(visible, '::-webkit-inner-spin-button').display,
    }
  })
  expect(spinnerDisplay.hidden).toBe('none')
  expect(spinnerDisplay.visible).not.toBe('none')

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
