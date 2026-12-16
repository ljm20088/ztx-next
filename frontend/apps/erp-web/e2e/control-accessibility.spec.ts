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
