import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
 testDir:'../../../',testMatch:['**/e2e/**/*.spec.ts','**/*E2eTest.spec.ts'],testIgnore:['**/platform-auth.spec.ts','**/tenant-auth.spec.ts','**/tenant-organization.spec.ts','**/PurchaseOrderLiveE2eTest.spec.ts','**/PurchaseOrderDemoE2eTest.spec.ts'],fullyParallel:true,workers:process.env.CI?4:undefined,reporter:[['list'],['html',{open:'never'}]],
 use:{baseURL:'http://127.0.0.1:5173',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[
  // 通用桌面 E2E 使用统一笔记本基准视口；视觉基准测试单独保持原有截图尺寸。
  {name:'chromium',testIgnore:['**/platform-auth.spec.ts','**/tenant-auth.spec.ts','**/tenant-organization.spec.ts','**/PurchaseOrderLiveE2eTest.spec.ts','**/PurchaseOrderDemoE2eTest.spec.ts','**/PlatformOptionDictionaryApiE2eTest.spec.ts','**/pad.spec.ts','**/pad-filter.spec.ts'],use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900},deviceScaleFactor:2,hasTouch:false,isMobile:false}},
  // Pad 使用桌面浏览器视口 + 真实触控能力，不启用手机 isMobile 布局。
  {name:'pad-landscape',testMatch:['**/frontend/apps/erp-web/e2e/control-accessibility.spec.ts','**/frontend/apps/erp-web/e2e/pad.spec.ts','**/frontend/apps/erp-web/e2e/pad-filter.spec.ts','**/frontend/apps/erp-web/e2e/grid-sticky.spec.ts','**/frontend/apps/erp-web/e2e/workspace.spec.ts','**/frontend/apps/erp-web/e2e/reports.spec.ts','**/frontend/apps/erp-web/e2e/metadata-runtime.spec.ts','**/frontend/apps/erp-web/e2e/metadata-designer.spec.ts','**/frontend/apps/erp-web/e2e/auth-entry.spec.ts','**/apps/platform/tenant/TenantManagementE2eTest.spec.ts','**/frontend/apps/erp-web/e2e/visual-regression.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:1180,height:820},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
  {name:'pad-portrait',testMatch:['**/frontend/apps/erp-web/e2e/control-accessibility.spec.ts','**/frontend/apps/erp-web/e2e/pad.spec.ts','**/frontend/apps/erp-web/e2e/pad-filter.spec.ts','**/frontend/apps/erp-web/e2e/workspace.spec.ts','**/frontend/apps/erp-web/e2e/metadata-runtime.spec.ts','**/frontend/apps/erp-web/e2e/reports.spec.ts','**/frontend/apps/erp-web/e2e/metadata-designer.spec.ts','**/frontend/apps/erp-web/e2e/auth-entry.spec.ts','**/apps/platform/tenant/TenantManagementE2eTest.spec.ts','**/frontend/apps/erp-web/e2e/visual-regression.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:768,height:1024},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
 ],
 webServer:{command:'pnpm dev',url:'http://127.0.0.1:5173',reuseExistingServer:!process.env.CI,timeout:120000}
})
