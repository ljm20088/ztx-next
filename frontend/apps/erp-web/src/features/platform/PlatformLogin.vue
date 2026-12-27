<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ZAlert, ZBrandMark, ZButton, ZFormField, ZInput, ZPasswordInput } from '@ztx/ui'
import { requestJson, formatApiError } from '../../shared/api'

const route = useRoute()
const router = useRouter()
const mode = ref<'login' | 'initialize'>('login')
const username = ref('')
const password = ref('')
const confirmPassword = ref('')
const totp = ref('')
const canInitialize = ref(false)
const statusReady = ref(false)
const mfaEnabled = ref(false)
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  try {
    const status = await requestJson<{ initialized: boolean; canInitialize?: boolean; mfaEnabled?: boolean }>('/api/v1/platform/auth/status', { cache: 'no-store' })
    mode.value = status.initialized ? 'login' : 'initialize'
    canInitialize.value = status.canInitialize === true
    mfaEnabled.value = status.mfaEnabled === true
    statusReady.value = true
  } catch (cause) {
    error.value = formatApiError(cause)
  }
})

async function submit() {
  error.value = ''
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
  busy.value = true
  try {
    const endpoint = mode.value === 'initialize'
      ? '/api/v1/platform/auth/initialize'
      : '/api/v1/platform/auth/login'
    if (mode.value === 'initialize' && !canInitialize.value) {
      throw new Error('请在服务器本机访问，或通过 SSH 本地端口转发访问后再初始化。')
    }
    const payload = mode.value === 'initialize'
      ? { username: username.value.trim(), password: password.value }
      : { username: username.value.trim(), password: password.value, totp: totp.value || undefined }
    await requestJson<unknown>(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
    const target = redirect.startsWith('/platform/') && redirect !== '/platform/login' ? redirect : '/platform/admin'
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
          <span class="mt-0.5 block text-ztx-caption text-ztx-muted">平台管理控制台</span>
        </div>
        <span class="ml-auto shrink-0 rounded-ztx-pill border border-ztx-border bg-ztx-surface-soft px-2.5 py-1 text-ztx-caption text-ztx-text-secondary">PLATFORM</span>
      </div>
      <div data-testid="platform-auth-heading" class="mb-6">
        <h1 class="my-2 text-ztx-page-title text-ztx-text">{{ mode === 'login' ? '平台管理员登录' : '创建平台管理员' }}</h1>
      </div>
      <ZAlert v-if="error && !statusReady" class="mb-3" tone="error" role="alert">{{ error }}</ZAlert>
      <form v-if="statusReady && (mode === 'login' || canInitialize)" data-testid="platform-auth-form" class="flex flex-col gap-3" novalidate @submit.prevent="submit">
        <ZFormField orientation="vertical" label="用户名" field-id="platform-username" required>
          <ZInput id="platform-username" v-model="username" autocomplete="username" required minlength="3" maxlength="80" placeholder="请输入平台管理员用户名" />
        </ZFormField>
        <ZFormField orientation="vertical" label="密码" field-id="platform-password" required>
          <ZPasswordInput id="platform-password" v-model="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" required minlength="8" placeholder="至少 8 位，包含字母和数字" />
        </ZFormField>
        <ZFormField orientation="vertical" v-if="mode === 'initialize'" label="确认密码" field-id="confirm-password" required>
          <ZPasswordInput id="confirm-password" v-model="confirmPassword" autocomplete="new-password" required minlength="8" placeholder="请再次输入密码" />
        </ZFormField>
        <ZFormField orientation="vertical" v-if="mode === 'login' && mfaEnabled" label="动态验证码" field-id="totp">
          <ZInput id="totp" v-model="totp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 位验证码" />
        </ZFormField>
        <ZAlert v-if="error" tone="error" role="alert">{{ error }}</ZAlert>
        <ZButton data-testid="platform-auth-submit" class="w-full" type="submit" size="lg" :disabled="busy">
          {{ busy ? '正在处理…' : mode === 'login' ? '安全登录' : '创建平台管理员' }}
        </ZButton>
      </form>
      <ZAlert v-if="mode === 'initialize' && !canInitialize" class="mt-3" tone="info">
        请在服务器本机访问，或通过 SSH 本地端口转发访问后再初始化。
      </ZAlert>
      <div class="mt-5 flex justify-center gap-1.5 text-ztx-caption text-ztx-muted"><span>企业用户？</span><RouterLink class="text-ztx-primary-strong no-underline hover:underline" to="/tenant/login">返回企业登录</RouterLink></div>
    </section>
  </main>
</template>
