import { expect, test } from '@playwright/test'

test('报表页面使用本地化标题、唯一导出入口和真实空状态', async ({ page }, testInfo) => {
  // Given 当前报表原型没有可用数据集、查询参数或指标定义。
  await page.goto('/reports/overview')

  // Then 路由内部标识映射为用户可理解的标题，不把 snake_case 暴露给用户。
  await expect(page.getByRole('heading', { name: '经营概览', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'overview', exact: true })).toHaveCount(0)

  // Then 报表级导出只有一个入口，未配置数据时明确禁用。
  const exportButton = page.getByRole('button', { name: '导出报表', exact: true })
  await expect(exportButton).toBeDisabled()
  await expect(page.getByRole('button', { name: /导出/ })).toHaveCount(1)

  // Then 查询参数、KPI、图表和结果区统一显示真实空状态，不展示伪造筛选项、日期或图表曲线。
  await expect(page.getByText('暂无查询参数')).toBeVisible()
  await expect(page.getByText('暂无指标定义')).toBeVisible()
  await expect(page.getByText('暂无趋势图表')).toBeVisible()
  await expect(page.getByText('暂无结构图表')).toBeVisible()
  await expect(page.getByText('暂无结果字段')).toBeVisible()
  await expect(page.locator('input, select')).toHaveCount(0)
  await expect(page.locator('svg[aria-label*="图表"]')).toHaveCount(0)
  // And 保存当前真实报表页截图供桌面 / Pad 人工审查。
  if (testInfo.project.name.includes('desktop') || testInfo.project.name.includes('pad')) {
    await page.screenshot({
      path: 'artifacts/frontend-visual-captures/report-' + testInfo.project.name + '.png',
      fullPage: true,
    })
  }

  // When 用户打开自定义报表与未知内部标识。
  await page.goto('/reports/custom')

  // Then 自定义报表同样使用本地化标题；未知 ID 回退为通用标题。
  await expect(page.getByRole('heading', { name: '自定义报表', exact: true })).toBeVisible()
  await page.goto('/reports/internal_report_code')
  await expect(page.getByRole('heading', { name: '报表详情', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'internal_report_code', exact: true })).toHaveCount(0)

})
