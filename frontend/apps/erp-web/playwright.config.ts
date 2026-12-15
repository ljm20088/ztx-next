import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
 testDir:'./e2e',testIgnore:['**/platform-auth.spec.ts','**/tenant-auth.spec.ts','**/tenant-organization.spec.ts','**/purchase-order-live.spec.ts'],fullyParallel:true,reporter:[['list'],['html',{open:'never'}]],
 use:{baseURL:'http://127.0.0.1:5173',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[
  {name:'chromium',testIgnore:['**/platform-auth.spec.ts','**/tenant-auth.spec.ts','**/tenant-organization.spec.ts','**/purchase-order-live.spec.ts','**/pad.spec.ts','**/pad-filter.spec.ts'],use:{...devices['Desktop Chrome']}},
  {name:'mobile-chrome',testIgnore:['**/auth-entry.spec.ts','**/platform-auth.spec.ts','**/tenant-auth.spec.ts','**/tenant-management.spec.ts','**/tenant-organization.spec.ts','**/purchase-order-live.spec.ts','**/pad.spec.ts','**/pad-filter.spec.ts','**/visual-regression.spec.ts'],use:{...devices['Pixel 7']}},
  // Pad 使用桌面浏览器视口 + 真实触控能力，不启用手机 isMobile 布局。
  {name:'pad-landscape',testMatch:['pad.spec.ts','pad-filter.spec.ts','reports.spec.ts','metadata-designer.spec.ts','auth-entry.spec.ts','tenant-management.spec.ts','visual-regression.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:1180,height:820},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
  {name:'pad-portrait',testMatch:['pad.spec.ts','reports.spec.ts','metadata-designer.spec.ts','auth-entry.spec.ts','tenant-management.spec.ts','visual-regression.spec.ts'],testIgnore:[],use:{...devices['Desktop Chrome'],viewport:{width:768,height:1024},deviceScaleFactor:2,hasTouch:true,isMobile:false}},
 ],
 webServer:{command:'pnpm dev',url:'http://127.0.0.1:5173',reuseExistingServer:!process.env.CI,timeout:120000}
})
