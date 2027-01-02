<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ZAlert, ZBrandMark, ZButton, ZFormField, ZInput, ZPasswordInput } from '@ztx/ui'
import { requestJson, formatApiError } from '../../shared/api'
import { invalidateOptionDictionaries } from '../../runtime/document/option-dictionaries'

const route = useRoute()
const router = useRouter()
const isPlatform = computed(() => route.path === '/platform/login')
const isTenantSetup = computed(() => !isPlatform.value && route.query.setup === '1')
const mode = ref<'login' | 'initialize'>('login')
const statusReady = ref(false)
const canInitialize = ref(false)
const mfaEnabled = ref(false)
const tenantCode = ref('')
const username = ref('')
const password = ref('')
const confirmPassword = ref('')
const totp = ref('')
const setupToken = ref('')
const busy = ref(false)
const error = ref('')

const title = computed(() => isPlatform.value
  ? mode.value === 'initialize' ? '创建平台管理员' : '平台管理员登录'
  : isTenantSetup.value ? '设置企业管理员账号' : '企业登录')
const subtitle = computed(() => isPlatform.value ? '平台管理控制台' : '企业工作区入口')

watch(isPlatform, async platform => {
  error.value = ''
  statusReady.value = !platform
  if (!platform) {
    mode.value = 'login'
    canInitialize.value = false
    mfaEnabled.value = false
    return
  }
  try {
    const status = await requestJson<{ initialized: boolean; canInitialize?: boolean; mfaEnabled?: boolean }>(
      '/api/v1/platform/auth/status',
      { cache: 'no-store' },
    )
    mode.value = status.initialized ? 'login' : 'initialize'
    canInitialize.value = status.canInitialize === true
    mfaEnabled.value = status.mfaEnabled === true
    statusReady.value = true
  } catch (cause) {
    error.value = formatApiError(cause)
  }
}, { immediate: true })

async function submit() {
  error.value = ''
  if (isPlatform.value) {
    if (username.value.trim().length < 3 || username.value.trim().length > 80) {
      error.value = '用户名长度必须为 3–80 个字符。'
      return
    }
    if (password.value.length < 8) {
      error.value = '密码至少需要 8 位。'
      return
    }
    if (mode.value === 'initialize' && password.value !== confirmPassword.value) {
      error.value = '两次输入的密码不一致。'
      return
    }
    if (mode.value === 'initialize' && !canInitialize.value) {
      error.value = '请在服务器本机访问，或通过 SSH 本地端口转发访问后再初始化。'
      return
    }
  } else {
    if (tenantCode.value.trim().length < 2 || tenantCode.value.trim().length > 40) {
      error.value = '企业编码长度必须为 2–40 个字符。'
      return
    }
    if (username.value.trim().length < 3 || username.value.trim().length > 80) {
      error.value = '用户名长度必须为 3–80 个字符。'
      return
    }
    if (password.value.length < 8) {
      error.value = '密码至少需要 8 位。'
      return
    }
    if (isTenantSetup.value && !setupToken.value.trim()) {
      error.value = '请输入一次性初始化凭据。'
      return
    }
    if (isTenantSetup.value && password.value !== confirmPassword.value) {
      error.value = '两次输入的密码不一致。'
      return
    }
  }

  busy.value = true
  try {
    let endpoint: string
    let payload: Record<string, string | undefined>
    if (isPlatform.value) {
      endpoint = mode.value === 'initialize' ? '/api/v1/platform/auth/initialize' : '/api/v1/platform/auth/login'
      payload = {
        username: username.value.trim(),
        password: password.value,
        totp: mode.value === 'login' ? (totp.value || undefined) : undefined,
      }
    } else if (isTenantSetup.value) {
      endpoint = '/api/v1/tenant/auth/setup'
      payload = {
        tenantCode: tenantCode.value.trim(),
        token: setupToken.value.trim(),
        username: username.value.trim(),
        password: password.value,
      }
    } else {
      endpoint = '/api/v1/tenant/auth/login'
      payload = { tenantCode: tenantCode.value.trim(), username: username.value.trim(), password: password.value }
    }

    await requestJson<unknown>(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!isPlatform.value) invalidateOptionDictionaries()

    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
    const target = isPlatform.value
      ? (redirect.startsWith('/platform/') && redirect !== '/platform/login' ? redirect : '/platform/admin')
      : (redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/platform/') && redirect !== '/platform'
        ? redirect
        : '/workspace')
    await router.replace(target)
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="grid min-h-screen place-items-center bg-ztx-page px-4 py-8">
    <section class="w-full max-w-ztx-auth-panel rounded-ztx-lg border border-ztx-border bg-ztx-surface px-8 py-8 shadow-[var(--ztx-shadow-popover)]">
      <div class="mb-7 flex items-center gap-3">
        <ZBrandMark size="lg" />
        <div class="min-w-0">
          <strong class="block text-ztx-section-title tracking-ztx-brand">ZTX</strong>
          <span class="mt-0.5 block text-ztx-caption text-ztx-muted">{{ subtitle }}</span>
        </div>
        <span class="ml-auto shrink-0 rounded-ztx-pill border border-ztx-border bg-ztx-surface-soft px-2.5 py-1 text-ztx-caption text-ztx-text-secondary">
          {{ isPlatform ? 'PLATFORM' : 'TENANT' }}
        </span>
      </div>

      <div data-testid="auth-heading" class="mb-6">
        <h1 class="my-2 text-ztx-page-title text-ztx-text">{{ title }}</h1>
      </div>

      <ZAlert v-if="isPlatform && error && !statusReady" class="mb-3" tone="error" role="alert">{{ error }}</ZAlert>

      <form v-if="!isPlatform || (statusReady && (mode === 'login' || canInitialize))" data-testid="auth-form" class="flex flex-col gap-3" novalidate @submit.prevent="submit">
        <ZFormField v-if="!isPlatform" orientation="vertical" label="企业编码" field-id="tenant-code" required>
          <ZInput id="tenant-code" v-model="tenantCode" required minlength="2" maxlength="40" autocomplete="organization" placeholder="请输入企业编码" />
        </ZFormField>
        <ZFormField v-if="isTenantSetup" orientation="vertical" label="一次性初始化凭据" field-id="setup-token" required>
          <ZInput id="setup-token" v-model="setupToken" required autocomplete="off" placeholder="由平台管理员提供" />
        </ZFormField>
        <ZFormField orientation="vertical" label="用户名" :field-id="isPlatform ? 'platform-username' : 'tenant-username'" required>
          <ZInput :id="isPlatform ? 'platform-username' : 'tenant-username'" v-model="username" autocomplete="username" required minlength="3" maxlength="80" placeholder="请输入用户名" />
        </ZFormField>
        <ZFormField orientation="vertical" label="密码" :field-id="isPlatform ? 'platform-password' : 'tenant-password'" required>
          <ZPasswordInput :id="isPlatform ? 'platform-password' : 'tenant-password'" v-model="password" :autocomplete="(isPlatform && mode === 'login') || !isPlatform ? 'current-password' : 'new-password'" required minlength="8" placeholder="至少 8 位，包含字母和数字" />
        </ZFormField>
        <ZFormField v-if="isPlatform && mode === 'login' && mfaEnabled" orientation="vertical" label="动态验证码" field-id="totp">
          <ZInput id="totp" v-model="totp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 位验证码" />
        </ZFormField>
        <ZFormField v-if="(isPlatform && mode === 'initialize') || isTenantSetup" orientation="vertical" label="确认密码" field-id="confirm-password" required>
          <ZPasswordInput id="confirm-password" v-model="confirmPassword" autocomplete="new-password" required minlength="8" placeholder="请再次输入密码" />
        </ZFormField>
        <ZAlert v-if="error" tone="error" role="alert">{{ error }}</ZAlert>
        <ZButton class="mt-0.5 w-full" type="submit" size="lg" :disabled="busy">
          {{ busy ? '正在处理…' : isPlatform ? (mode === 'login' ? '安全登录' : '创建平台管理员') : isTenantSetup ? '完成账号设置' : '安全登录' }}
        </ZButton>
      </form>

      <ZAlert v-if="isPlatform && mode === 'initialize' && statusReady && !canInitialize" class="mt-3" tone="info">
        请在服务器本机访问，或通过 SSH 本地端口转发访问后再初始化。
      </ZAlert>

      <div v-if="!isPlatform && !isTenantSetup" class="mt-5 flex justify-center gap-1.5 text-ztx-caption text-ztx-muted">
        <span>首次使用？</span>
        <RouterLink class="text-ztx-primary-strong no-underline hover:underline" to="/tenant/login?setup=1">设置企业管理员账号</RouterLink>
      </div>

      <div v-if="(isPlatform && mode === 'login') || !isPlatform" class="mt-5 flex justify-center gap-1.5 text-ztx-caption text-ztx-muted">
        <span>{{ isPlatform ? '企业用户？' : '平台运营人员？' }}</span>
        <RouterLink class="text-ztx-primary-strong no-underline hover:underline" :to="isPlatform ? '/tenant/login' : '/platform/login'">
          {{ isPlatform ? '返回企业登录' : '平台管理登录' }}
        </RouterLink>
      </div>
    </section>
  </main>
</template>
