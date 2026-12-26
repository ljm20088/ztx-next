<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ZAlert, ZButton, ZEmptyState, ZFormField, ZInput } from '@ztx/ui'
import { createJsonRequesterWithAuthRedirect, formatApiError } from '../../shared/api'
import ListView from '../../runtime/document/views/ListView.vue'
import type { DocumentRecord } from '../../runtime/document/document-client'
import { createTenantListDataSource, type PlatformTenant } from './tenant-list-data-source'

type Tenant = PlatformTenant
const router = useRouter()
const code = ref('')
const name = ref('')
const setupToken = ref('')
const message = ref('')
const error = ref('')
const listError = ref('')
const busy = ref(false)
const listRevision = ref(0)

const request = createJsonRequesterWithAuthRedirect(() => router.replace('/platform/login'))
const tenantListDataSource = createTenantListDataSource(
  () => request<{ items: Tenant[] }>('/api/v1/platform/tenants'),
)

function refreshTenantList() {
  // 生命周期命令完成后重建列表视图，列表数据仍统一经 Metadata List Runtime 读取。
  listRevision.value += 1
}

function handleListError(value: string) {
  listError.value = value
}

function handleListSuccess() {
  listError.value = ''
}

async function copySetupToken() {
  try {
    await navigator.clipboard.writeText(setupToken.value)
    message.value = '初始化凭据已复制'
  } catch {
    error.value = '无法访问剪贴板，请手动复制凭据'
  }
}

async function createTenant() {
  error.value = ''
  message.value = ''
  setupToken.value = ''
  const normalizedCode = code.value.trim()
  const normalizedName = name.value.trim()
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(normalizedCode)) {
    error.value = '租户编码需为 2–40 位小写字母、数字、下划线或连字符，且以字母开头。'
    return
  }
  if (normalizedName.length < 2 || normalizedName.length > 160) {
    error.value = '租户名称长度必须为 2–160 个字符。'
    return
  }
  busy.value = true
  try {
    const result = await request<{ setupToken?: string; tenant: Tenant }>(
      '/api/v1/platform/tenants',
      'POST',
      { code: normalizedCode, name: normalizedName },
    )
    setupToken.value = result.setupToken ?? ''
    message.value = result.tenant.status === 'ACTIVE'
      ? '租户开通成功'
      : '租户已存在，当前状态：' + result.tenant.status
    code.value = ''
    name.value = ''
    refreshTenantList()
  } catch (cause) {
    error.value = formatApiError(cause)
    refreshTenantList()
  } finally {
    busy.value = false
  }
}

async function act(tenant: Pick<Tenant, 'id' | 'status'>, action: 'enable' | 'disable' | 'retry') {
  busy.value = true
  error.value = ''
  message.value = ''
  setupToken.value = ''
  try {
    const result = await request<{ setupToken?: string }>(
      '/api/v1/platform/tenants/' + encodeURIComponent(tenant.id) + '/' + action,
      'POST',
    )
    setupToken.value = result.setupToken ?? ''
    message.value = '操作成功'
    refreshTenantList()
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    busy.value = false
  }
}

function actOnRecord(record: DocumentRecord, action: 'enable' | 'disable' | 'retry') {
  const tenant = {
    id: String(record.id ?? ''),
    status: String(record.status ?? '') as Tenant['status'],
  }
  void act(tenant, action)
}
</script>

<template>
  <section class="mx-auto w-full max-w-ztx-content text-ztx-text">
    <header class="mb-4 flex items-center justify-between gap-3">
      <div>
        <h1 class="m-0 text-ztx-page-title">租户管理</h1>
        <p class="mt-1.5 text-ztx-caption text-ztx-muted">由平台管理员创建和管理租户；每个租户使用独立 PostgreSQL 数据库。</p>
      </div>
      <ZButton variant="secondary" @click="router.push('/platform/admin')">返回平台控制台</ZButton>
    </header>

    <ZAlert v-if="message" class="mb-3" tone="success">{{ message }}</ZAlert>
    <ZAlert v-if="error" class="mb-3" tone="error" role="alert">{{ error }}</ZAlert>
    <ZAlert v-if="listError" class="mb-3" tone="error" role="alert">{{ listError }}</ZAlert>

    <section class="mb-4 rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
      <h2 class="mb-3 text-ztx-section-title font-semibold">开通租户</h2>
      <form class="grid grid-cols-[minmax(0,1fr)_1.5fr_auto] items-end gap-2.5 max-[900px]:grid-cols-1" novalidate @submit.prevent="createTenant">
        <ZFormField label="租户编码" field-id="tenant-code" required>
          <ZInput id="tenant-code" v-model="code" required minlength="2" maxlength="40" pattern="[a-z][a-z0-9_-]+" placeholder="例如：acme" />
        </ZFormField>
        <ZFormField label="租户名称" field-id="tenant-name" required>
          <ZInput id="tenant-name" v-model="name" required minlength="2" maxlength="160" placeholder="企业或客户名称" />
        </ZFormField>
        <ZButton type="submit" :disabled="busy">创建并开通</ZButton>
      </form>
      <p class="mt-1.5 text-ztx-caption leading-relaxed text-ztx-muted">开通会创建独立数据库并执行初始化迁移。开通成功后会显示一次性租户管理员初始化凭据，请及时交付给租户管理员。</p>
      <div v-if="setupToken" class="mt-3 flex flex-wrap items-center gap-3 bg-ztx-surface-warm p-2.5 text-ztx-caption">
        <strong>租户管理员一次性初始化凭据（24 小时有效）</strong>
        <code class="break-all font-mono">{{ setupToken }}</code>
        <ZButton variant="secondary" @click="copySetupToken">复制凭据</ZButton>
      </div>
    </section>

    <section class="mb-4 min-h-[360px] rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
      <div class="mb-2 flex items-center justify-between gap-3">
        <h2 class="m-0 text-ztx-section-title font-semibold">租户列表</h2>
        <span class="text-ztx-caption text-ztx-muted">数据来自平台控制面租户注册表</span>
      </div>
      <ListView
        :key="listRevision"
        doctype="platform_tenant"
        :data-source="tenantListDataSource"
        :show-create="false"
        @load-error="handleListError"
        @load-success="handleListSuccess"
      >
        <template #row-actions="{ record }">
          <ZButton
            v-if="record.status === 'ACTIVE'"
            variant="ghost"
            size="sm"
            :disabled="busy"
            @click="actOnRecord(record, 'disable')"
          >停用</ZButton>
          <ZButton
            v-if="record.status === 'INACTIVE'"
            variant="ghost"
            size="sm"
            :disabled="busy"
            @click="actOnRecord(record, 'enable')"
          >启用</ZButton>
          <ZButton
            v-if="record.status === 'FAILED' || record.status === 'PROVISIONING'"
            variant="ghost"
            size="sm"
            :disabled="busy"
            @click="actOnRecord(record, 'retry')"
          >重试开通</ZButton>
        </template>
        <template #loading-state>
          <ZEmptyState kind="loading" title="正在加载租户" description="正在读取平台租户清单。" />
        </template>
        <template #error-state="{ error: listError, retry }">
          <ZEmptyState kind="error" title="租户清单暂不可用" :description="listError">
            <template #action>
              <ZButton variant="secondary" size="sm" @click="retry()">重试</ZButton>
            </template>
          </ZEmptyState>
        </template>
        <template #empty-state>
          <ZEmptyState kind="empty" title="暂无租户" description="创建并开通第一个租户后，将在这里显示。" />
        </template>
      </ListView>
    </section>
  </section>
</template>
