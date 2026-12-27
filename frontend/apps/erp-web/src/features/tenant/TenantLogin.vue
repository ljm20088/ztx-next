<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ZAlert, ZBrandMark, ZButton, ZFormField, ZInput, ZPasswordInput } from '@ztx/ui'
import { requestJson, formatApiError } from '../../shared/api'
import { invalidateOptionDictionaries } from '../../runtime/document/option-dictionaries'

const route=useRoute(),router=useRouter()
const mode = computed(() => route.query.setup === '1' ? 'setup' : 'login')
const tenantCode=ref(''),username=ref(''),password=ref(''),confirmPassword=ref(''),setupToken=ref('')
const busy=ref(false),error=ref('')

async function submit(){
 error.value=''
 if(tenantCode.value.trim().length<2||tenantCode.value.trim().length>40){error.value='企业编码长度必须为 2–40 个字符。';return}
 if(username.value.trim().length<3||username.value.trim().length>80){error.value='用户名长度必须为 3–80 个字符。';return}
 if(password.value.length<8){error.value='密码至少需要 8 位。';return}
 if(mode.value==='setup'&&!setupToken.value.trim()){error.value='请输入一次性初始化凭据。';return}
 if(mode.value==='setup'&&password.value!==confirmPassword.value){error.value='两次输入的密码不一致。';return}
 busy.value=true
 try{
  const endpoint=mode.value==='setup'?'/api/v1/tenant/auth/setup':'/api/v1/tenant/auth/login'
  const payload=mode.value==='setup'
   ?{tenantCode:tenantCode.value.trim(),token:setupToken.value.trim(),username:username.value.trim(),password:password.value}
   :{tenantCode:tenantCode.value.trim(),username:username.value.trim(),password:password.value}
  await requestJson(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
  // 登录可能切换到另一个租户；不能复用上一个租户的字典标签缓存。
  invalidateOptionDictionaries()
  const redirect=typeof route.query.redirect==='string'?route.query.redirect:''
  const target=redirect.startsWith('/')&&!redirect.startsWith('//')&&!redirect.startsWith('/platform/')&&redirect!=='/platform'?redirect:'/workspace'
  await router.replace(target)
 }catch(cause){error.value=formatApiError(cause)}
 finally{busy.value=false}
}
</script>

<template>
 <main class="grid min-h-screen place-items-center bg-ztx-page px-4 py-8">
  <section class="w-full max-w-ztx-auth-panel rounded-ztx-lg border border-ztx-border bg-ztx-surface px-8 py-8 shadow-[var(--ztx-shadow-popover)]">
   <div class="mb-7 flex items-center gap-3">
    <ZBrandMark size="lg" />
    <div class="min-w-0">
     <strong class="block text-ztx-section-title tracking-ztx-brand">ZTX</strong>
     <span class="mt-0.5 block text-ztx-caption text-ztx-muted">企业工作区入口</span>
    </div>
    <span class="ml-auto shrink-0 rounded-ztx-pill border border-ztx-border bg-ztx-surface-soft px-2.5 py-1 text-ztx-caption text-ztx-text-secondary">TENANT</span>
   </div>
   <div class="mb-6"><h1 class="text-ztx-page-title text-ztx-text">{{mode==='login'?'企业登录':'设置企业管理员账号'}}</h1></div>
   <form class="flex flex-col gap-3" novalidate @submit.prevent="submit">
    <ZFormField orientation="vertical" label="企业编码" field-id="tenant-code" required><ZInput id="tenant-code" v-model="tenantCode" required minlength="2" maxlength="40" autocomplete="organization" placeholder="请输入企业编码"/></ZFormField>
    <ZFormField orientation="vertical" v-if="mode==='setup'" label="一次性初始化凭据" field-id="setup-token" required><ZInput id="setup-token" v-model="setupToken" required autocomplete="off" placeholder="由平台管理员提供"/></ZFormField>
    <ZFormField orientation="vertical" label="用户名" field-id="tenant-username" required><ZInput id="tenant-username" v-model="username" required minlength="3" maxlength="80" autocomplete="username" placeholder="请输入用户名"/></ZFormField>
    <ZFormField orientation="vertical" label="密码" field-id="tenant-password" required><ZPasswordInput id="tenant-password" v-model="password" required minlength="8" :autocomplete="mode==='login'?'current-password':'new-password'" placeholder="至少 8 位，包含字母和数字"/></ZFormField>
    <ZFormField orientation="vertical" v-if="mode==='setup'" label="确认密码" field-id="confirm-password" required><ZPasswordInput id="confirm-password" v-model="confirmPassword" required minlength="8" autocomplete="new-password"/></ZFormField>
    <ZAlert v-if="error" tone="error" role="alert">{{error}}</ZAlert>
    <ZButton class="mt-0.5 w-full" type="submit" size="lg" :disabled="busy">{{busy?'正在处理…':mode==='login'?'安全登录':'完成账号设置'}}</ZButton>
   </form>
   <div v-if="mode === 'setup'" class="mt-3 flex justify-center text-ztx-caption text-ztx-muted"><RouterLink class="text-ztx-primary-strong no-underline hover:underline" to="/tenant/login">返回企业登录</RouterLink></div>
  <div class="mt-3.5 flex justify-center gap-1.5 text-ztx-caption text-ztx-muted"><span>平台运营人员？</span><RouterLink class="text-ztx-primary-strong no-underline hover:underline" to="/platform/login">平台管理登录</RouterLink></div>
  </section>
 </main>
</template>
