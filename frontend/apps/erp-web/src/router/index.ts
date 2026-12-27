import { createRouter, createWebHistory } from 'vue-router'
import WorkspaceHome from '../features/workspace/WorkspaceHome.vue'
import PlaceholderView from '../features/system/PlaceholderView.vue'
import PlatformAdmin from '../features/platform/PlatformAdmin.vue'
import Login from '../features/auth/Login.vue'
import PlatformOperations from '../features/platform/PlatformOperations.vue'
import PlatformAudit from '../features/platform/PlatformAudit.vue'
import TenantAccount from '../features/tenant/TenantAccount.vue'
import PlatformAccount from '../features/platform/PlatformAccount.vue'
import TenantOrganization from '../features/tenant/TenantOrganization.vue'
import MetadataDesigner from '../features/metadata/MetadataDesigner.vue'
import ListView from '../runtime/document/views/ListView.vue'
import FormView from '../runtime/document/views/FormView.vue'
import ReportView from '../features/reports/ReportView.vue'
import NumberingSettings from '../features/system/NumberingSettings.vue'
import { createJsonRequesterWithAuthRedirect } from '../shared/api'
import { createPlatformTenantDataSource } from '../features/platform/tenant-list-data-source'
import { platformDocumentClient } from '../runtime/document/document-client'
import { ApiRequestError, requestJson } from '../shared/api'

const platformRequest = createJsonRequesterWithAuthRedirect(() => {
  if (window.location.pathname !== '/platform/login') window.location.replace('/platform/login')
})
const platformTenantDataSource = createPlatformTenantDataSource(platformRequest)

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'system-entry', component: WorkspaceHome, meta: { title: '工作台', closable: false } },
    { path: '/tenant/login', name: 'tenant-login', component: Login, meta: { title: '企业登录', closable: false, public: true } },
    { path: '/tenant/setup', redirect: { name: 'tenant-login', query: { setup: '1' } } },
    { path: '/tenant/account', name: 'tenant-account', component: TenantAccount, meta: { title: '修改密码', closable: true } },
    { path: '/workspace', name: 'workspace', component: WorkspaceHome, meta: { title: '工作台', closable: false } },
    { path: '/purchase/orders', redirect: '/developer/lists/purchase_order' },
    { path: '/purchase/suppliers', redirect: '/developer/lists/supplier' },
    { path: '/purchase/items', redirect: '/developer/lists/item' },
    { path: '/platform/login', name: 'platform-login', component: Login, meta: { title: '平台管理登录', closable: false, public: true } },
    { path: '/platform/admin', name: 'platform-admin', component: PlatformAdmin, meta: { title: '平台概览', closable: true } },
    { path: '/platform/account', name: 'platform-account', component: PlatformAccount, meta: { title: '修改密码', closable: true } },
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
    {
      path: '/platform/dictionaries',
      name: 'platform-dictionaries',
      component: ListView,
      props: {
        doctype: 'Option Dictionary',
        dataSource: platformDocumentClient,
        documentRouteBase: '/platform/dictionaries',
      },
      meta: { title: '字典管理', closable: true },
    },
    {
      path: '/platform/dictionaries/new',
      name: 'platform-dictionary-create',
      component: FormView,
      props: {
        doctype: 'Option Dictionary',
        dataSource: platformDocumentClient,
        documentRouteBase: '/platform/dictionaries',
      },
      meta: { title: '新建字典', closable: true },
    },
    {
      path: '/platform/dictionaries/:id',
      name: 'platform-dictionary-detail',
      component: FormView,
      props: {
        doctype: 'Option Dictionary',
        dataSource: platformDocumentClient,
        documentRouteBase: '/platform/dictionaries',
      },
      meta: { title: '字典', closable: true },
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


type SessionState = 'authenticated' | 'unauthenticated' | 'unavailable'

async function verifySession(endpoint: string): Promise<SessionState> {
  try {
    await requestJson(endpoint, { cache: 'no-store' })
    return 'authenticated'
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 401) return 'unauthenticated'
    // 网络错误、服务端错误和权限配置错误都不能被误判为“未登录”。
    return 'unavailable'
  }
}

// 路由守卫只负责入口体验；每个业务 API 仍必须由后端独立认证和授权。
router.beforeEach(async to => {
  if (to.meta.public === true) return true

  if (to.path === '/') {
    let platformInitialized: boolean
    try {
      const status = await requestJson<{ initialized: boolean }>('/api/v1/platform/auth/status', { cache: 'no-store' })
      platformInitialized = status.initialized
    } catch {
      // 初始化状态不可确认时，交由平台入口展示服务错误；绝不将故障视为未初始化。
      return '/platform/login'
    }
    if (!platformInitialized) return '/platform/login'

    const platform = await verifySession('/api/v1/platform/auth/me')
    if (platform === 'authenticated') return '/platform/admin'

    const tenant = await verifySession('/api/v1/tenant/auth/me')
    if (tenant === 'authenticated') return '/workspace'

    if (platform === 'unauthenticated' && tenant === 'unauthenticated') {
      return { path: '/tenant/login', query: { redirect: '/workspace' } }
    }
    // 任一认证服务不可用时停留在工作区入口，不把服务故障伪装成退出登录。
    return true
  }

  const platformRoute = to.path.startsWith('/platform/') && to.path !== '/platform/login'
  const endpoint = platformRoute ? '/api/v1/platform/auth/me' : '/api/v1/tenant/auth/me'
  const state = await verifySession(endpoint)

  if (state !== 'unauthenticated') return true

  return {
    path: platformRoute ? '/platform/login' : '/tenant/login',
    query: { redirect: to.fullPath },
  }
})

// 仅开发环境提供真实浏览器组件键盘验收入口，不进入生产路由。
if (import.meta.env.DEV) {
  router.addRoute({
    path: '/__test/controls',
    name: 'control-accessibility-harness',
    component: () => import('../dev/ControlAccessibilityHarness.vue'),
    meta: { public: true },
  })
}
