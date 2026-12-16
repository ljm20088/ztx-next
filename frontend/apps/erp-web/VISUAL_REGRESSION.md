# 前端视觉回归基准

## 覆盖范围

视觉回归与功能 E2E 分开执行。当前视觉基准用例覆盖以下五类代表性页面：

| 页面 | 基准用例 | 视口 |
| --- | --- | --- |
| 工作台 | `workspace.png` | 桌面 Chromium、Pad 横屏、Pad 竖屏 |
| 报表概览 | `report-overview.png` | 桌面 Chromium、Pad 横屏、Pad 竖屏 |
| 企业登录 | `tenant-login.png` | 桌面 Chromium、Pad 横屏、Pad 竖屏 |
| DocType 元数据设计器 | `metadata-designer.png` | 桌面 Chromium、Pad 横屏、Pad 竖屏 |
| 平台租户管理（真实空列表） | `tenant-management.png` | 桌面 Chromium、Pad 横屏、Pad 竖屏 |

每个页面在每个目标视口下独立运行一个 Playwright 用例，共 15 个页面 / 视口组合。手机浏览器不属于本 Web 项目的支持范围：应用最小视口宽度为 768 CSS px（Pad 竖屏基准），不提供手机专属布局，也不配置手机 Playwright 项目。采购订单列表、表单及筛选面板目前仍由既有 E2E 截图采集和功能断言覆盖，尚未纳入像素级视觉基准；不得将这些人工审查截图误报为像素差异门禁。

## 基准生成原则

基准图属于设计验收结果，不能从未经用户确认的页面自动生成并提交。首次建立或有意更新基准前，必须先完成截图人工审查并取得用户确认。

在 `frontend` 目录执行：

```bash
ZTX_UPDATE_VISUAL_BASELINES=1 pnpm --filter @ztx/erp-web exec playwright test e2e/visual-regression.spec.ts --project=chromium --project=pad-landscape --project=pad-portrait --update-snapshots
```

审查 Playwright 生成的 `e2e/visual-regression.spec.ts-snapshots/` 图片后，才将基准图提交到同一实施分支。不要在 CI 中设置 `ZTX_UPDATE_VISUAL_BASELINES`。

## CI 行为

- 基准图不存在时，用例明确标记为 skipped，不会把当前截图偷偷当作基准。
- 基准图存在时，CI 自动执行像素差异比较；超过 1% 像素差异即失败，并由 Playwright HTML 报告保存差异图。
- 动画被禁用、光标隐藏，截图按 CSS 像素比较，减少非业务动态噪声。
- 视觉回归失败不得通过更新基准来消除；先审查差异，再决定是否属于有意设计变更。
- CI 的视觉证据清单同时列出实际采集的截图文件；截图采集成功不等于像素差异测试通过。像素回归用例的 passed / failed / skipped 状态以 Playwright 功能报告为准，基准缺失时 skipped 是预期状态，不得计为视觉通过。
