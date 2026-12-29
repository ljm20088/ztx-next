import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
 testDir: '../../../',
  testMatch: ['**/*E2eTest.spec.ts'],
  testIgnore: [
    '**/PlatformAuthE2eTest.spec.ts',
    '**/TenantAuthE2eTest.spec.ts',
    '**/tenant-organization.spec.ts',
    '**/PurchaseOrderLiveE2eTest.spec.ts',
    '**/PurchaseOrderDemoE2eTest.spec.ts',
    '**/PlatformTenantApiE2eTest.spec.ts',
  ],
  fullyParallel: true,workers:process.env.CI?4:undefined,reporter:[['list'],['html',{open:'never'}]],
 use:{baseURL:'http://127.0.0.1:5173',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[
  // 通用桌面 E2E 使用统一笔记本基准视口；视觉基准测试单独保持原有截图尺寸。
  {name:'chromium',testIgnore: ['**/PlatformAuthE2eTest.spec.ts', '**/TenantAuthE2eTest.spec.ts', '**/tenant-organization.spec.ts', '**/PurchaseOrderLiveE2eTest.spec.ts', '**/PurchaseOrderDemoE2eTest.spec.ts', '**/PlatformOptionDictionaryApiE2eTest.spec.ts', '**/PlatformTenantApiE2eTest.spec.ts', '**/WorkspacePadE2eTest.spec.ts', '**/ListFilterPadE2eTest.spec.ts'],use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900},deviceScaleFactor:2,hasTouch:false,isMobile:false}},
  // Pad 使用桌面浏览器视口 + 真实触控能力，不启用手机 isMobile 布局。
  {name:'pad-landscape',testMatch:['**/frontend/packages/ui/ComponentAccessibilityE2eTest.spec.ts','**/frontend/apps/erp-web/src/features/workspace/WorkspacePadE2eTest.spec.ts','**/frontend/apps/erp-web/src/runtime/document/views/ListFilterPadE2eTest.spec.ts','**/frontend/apps/erp-web/src/runtime/document/views/ListGridE2eTest.spec.ts','**/frontend/apps/erp-web/src/shell/workspace/WorkspaceE2eTest.spec.ts','**/frontend/apps/erp-web/src/features/reports/ReportViewE2eTest.spec.ts','**/apps/purchase/purchase_order/PurchaseOrderRuntimeE2eTest.spec.ts','**/frontend/apps/erp-web/src/features/metadata/MetadataDesignerE2eTest.spec.ts','**/apps/platform/tenant/UnifiedAuthEntryE2eTest.spec.ts','**/apps/platform/tenant/TenantManagementE2eTest.spec.ts','**/frontend/apps/erp-web/src/visual/VisualRegressionE2eTest.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:1180,height:820},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
  {name:'pad-portrait',testMatch:['**/frontend/apps/erp-web/src/features/workspace/WorkspacePadE2eTest.spec.ts','**/frontend/apps/erp-web/src/runtime/document/views/ListFilterPadE2eTest.spec.ts','**/frontend/apps/erp-web/src/shell/workspace/WorkspaceE2eTest.spec.ts','**/apps/purchase/purchase_order/PurchaseOrderRuntimeE2eTest.spec.ts','**/frontend/apps/erp-web/src/features/reports/ReportViewE2eTest.spec.ts','**/frontend/apps/erp-web/src/features/metadata/MetadataDesignerE2eTest.spec.ts','**/apps/platform/tenant/UnifiedAuthEntryE2eTest.spec.ts','**/apps/platform/tenant/TenantManagementE2eTest.spec.ts','**/frontend/apps/erp-web/src/visual/VisualRegressionE2eTest.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:768,height:1024},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
 ],
 webServer:{command:'pnpm dev',url:'http://127.0.0.1:5173',reuseExistingServer:!process.env.CI,timeout:120000}
})
