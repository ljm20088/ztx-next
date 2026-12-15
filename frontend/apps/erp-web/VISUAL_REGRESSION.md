# 前端视觉回归基准

## 覆盖范围

视觉回归与功能 E2E 分开执行。当前基准用例覆盖工作台与报表页，并在 Chromium 下分别运行桌面、Pad 横屏（1180×820）和 Pad 竖屏（768×1024）视口。手机项目不参与本轮视觉基准。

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
