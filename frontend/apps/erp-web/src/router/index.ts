import { createRouter, createWebHistory } from 'vue-router'
import WorkspaceHome from '../features/workspace/WorkspaceHome.vue'
import PlaceholderView from '../features/system/PlaceholderView.vue'
import PlatformLogin from '../features/platform/PlatformLogin.vue'
import PlatformAdmin from '../features/platform/PlatformAdmin.vue'
import TenantLogin from '../features/tenant/TenantLogin.vue'
import PlatformOperations from '../features/platform/PlatformOperations.vue'
import PlatformAudit from '../features/platform/PlatformAudit.vue'
import TenantAccount from '../features/tenant/TenantAccount.vue'
import TenantOrganization from '../features/tenant/TenantOrganization.vue'
import MetadataDesigner from '../features/metadata/MetadataDesigner.vue'
import ListView from '../runtime/document/views/ListView.vue'
import FormView from '../runtime/document/views/FormView.vue'
import ReportView from '../features/reports/ReportView.vue'
import NumberingSettings from '../features/system/NumberingSettings.vue'
import { createJsonRequesterWithAuthRedirect } from '../shared/api'
import { createPlatformTenantDataSource } from '../features/platform/tenant-list-data-source'

const platformRequest = createJsonRequesterWithAuthRedirect(() => {
  if (window.location.pathname !== '/platform/login') window.location.replace('/platform/login')
})
const platformTenantDataSource = createPlatformTenantDataSource(platformRequest)

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/workspace' },
    { path: '/tenant/login', name: 'tenant-login', component: TenantLogin, meta: { title: '企业登录', closable: false, public: true } },
    { path: '/tenant/account', name: 'tenant-account', component: TenantAccount, meta: { title: '账户与安全', closable: true } },
    { path: '/workspace', name: 'workspace', component: WorkspaceHome, meta: { title: '工作台', closable: false } },
    { path: '/purchase/orders', redirect: '/developer/lists/purchase_order' },
    { path: '/purchase/suppliers', redirect: '/developer/lists/supplier' },
    { path: '/purchase/items', redirect: '/developer/lists/item' },
    { path: '/platform/login', name: 'platform-login', component: PlatformLogin, meta: { title: '平台管理登录', closable: false, public: true } },
    { path: '/platform/admin', name: 'platform-admin', component: PlatformAdmin, meta: { title: '平台概览', closable: true } },
    {
      path: '/platform/tenants',
      name: 'platform-tenants',
      component: ListView,
      props: {
        doctype: 'Platform Tenant',
        dataSource: platformTenantDataSource,
        documentRouteBase: '/platform/tenants',
      },
      meta: { title: '租户管理', closable: true },
    },
    {
      path: '/platform/tenants/new',
      name: 'platform-tenant-create',
      component: FormView,
      props: {
        doctype: 'Platform Tenant',
        dataSource: platformTenantDataSource,
        documentRouteBase: '/platform/tenants',
      },
      meta: { title: '新建租户', closable: true },
    },
    {
      path: '/platform/tenants/:id',
      name: 'platform-tenant-detail',
      component: FormView,
      props: {
        doctype: 'Platform Tenant',
        dataSource: platformTenantDataSource,
        documentRouteBase: '/platform/tenants',
        allowDelete: false,
      },
      meta: { title: '租户', closable: true },
    },
    { path: '/platform/operations', name: 'platform-operations', component: PlatformOperations, meta: { title: '运维管理', closable: true } },
    { path: '/platform/audit', name: 'platform-audit', component: PlatformAudit, meta: { title: '安全审计', closable: true } },
    { path: '/enterprise/:feature', name: 'tenant-organization', component: TenantOrganization, meta: { title: '企业与组织管理', closable: true } },
    { path: '/developer/doctypes', name: 'metadata-designer', component: MetadataDesigner, meta: { title: 'DocType 元数据设计器', closable: true } },
    { path: '/developer/lists/:doctype', name: 'metadata-list', component: ListView, meta: { title: '元数据列表', closable: true } },
    { path: '/developer/documents/:doctype/:id?', name: 'metadata-document', component: FormView, meta: { title: '元数据单据', closable: true } },
    { path: '/reports/:reportId', name: 'report-view', component: ReportView, meta: { title: '报表', closable: true } },
    { path: '/system/numbering', name: 'numbering-settings', component: NumberingSettings, meta: { title: '编号管理', closable: true } },
    { path: '/:section/:feature', name: 'feature', component: PlaceholderView },
    { path: '/:pathMatch(.*)*', redirect: '/workspace' },
  ],
})


// 仅开发环境提供真实浏览器组件键盘验收入口，不进入生产路由。
if (import.meta.env.DEV) {
  router.addRoute({
    path: '/__test/controls',
    name: 'control-accessibility-harness',
    component: () => import('../dev/ControlAccessibilityHarness.vue'),
  })
}
