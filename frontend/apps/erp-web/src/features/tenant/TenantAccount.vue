<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ZAlert, ZButton, ZFormField, ZInput } from '@ztx/ui'
import { formatApiError, requestJsonWithAuthRedirect } from '../../shared/api'
const router=useRouter()
const identity=ref<{tenantCode:string;username:string;role:string}|null>(null)
const profileError=ref('')
const oldPassword=ref(''),newPassword=ref(''),confirmPassword=ref(''),message=ref(''),error=ref(''),busy=ref(false)
async function loadIdentity(){
 try{
  identity.value=await requestJsonWithAuthRedirect<{tenantCode:string;username:string;role:string}>('/api/v1/tenant/auth/me',{cache:'no-store'},()=>router.replace('/tenant/login'))
 }catch(cause){profileError.value=formatApiError(cause)}
}
onMounted(()=>{void loadIdentity()})
async function updatePassword(){
 message.value='';error.value='';busy.value=true
 if(newPassword.value!==confirmPassword.value){error.value='两次输入的新密码不一致';busy.value=false;return}
 try{
  await requestJsonWithAuthRedirect('/api/v1/tenant/auth/password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({oldPassword:oldPassword.value,newPassword:newPassword.value})},()=>router.replace('/tenant/login'))
  oldPassword.value='';newPassword.value='';confirmPassword.value='';message.value='密码已更新，其他活动会话已撤销。'
 }catch(cause){
  error.value=formatApiError(cause)
 }
 finally{busy.value=false}
}
</script>
<template>
 <section class="mx-auto flex w-full max-w-[520px] flex-col gap-3 text-ztx-text">
  <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-[18px]">
   <h2 class="mb-[10px] text-ztx-section-title font-semibold">个人资料</h2>
   <ZAlert v-if="profileError" tone="error" role="alert">{{profileError}}</ZAlert>
   <dl v-else-if="identity" class="m-0">
    <div class="flex justify-between gap-3 border-b border-ztx-border py-[9px] text-ztx-body"><dt class="text-ztx-muted">企业编码</dt><dd class="m-0 font-medium text-ztx-text">{{identity.tenantCode}}</dd></div>
    <div class="flex justify-between gap-3 border-b border-ztx-border py-[9px] text-ztx-body"><dt class="text-ztx-muted">用户名</dt><dd class="m-0 font-medium text-ztx-text">{{identity.username}}</dd></div>
    <div class="flex justify-between gap-3 py-[9px] text-ztx-body"><dt class="text-ztx-muted">账户角色</dt><dd class="m-0 font-medium text-ztx-text">{{identity.role === 'TENANT_ADMIN' ? '企业管理员' : '企业用户'}}</dd></div>
   </dl>
   <p v-else class="m-0 text-ztx-caption text-ztx-muted">正在读取账户资料…</p>
  </section>
  <section id="password-settings" class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-[18px]">
   <h2 class="mb-[14px] text-ztx-section-title font-semibold">修改密码</h2>
   <form class="flex flex-col gap-3" @submit.prevent="updatePassword">
    <ZFormField label="当前密码" field-id="old-password" required><ZInput id="old-password" v-model="oldPassword" type="password" autocomplete="current-password" required/></ZFormField>
    <ZFormField label="新密码" field-id="new-password" required><ZInput id="new-password" v-model="newPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="至少 8 位，且同时包含字母和数字"/></ZFormField>
    <ZFormField label="确认新密码" field-id="confirm-password" required><ZInput id="confirm-password" v-model="confirmPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="再次输入新密码"/></ZFormField>
    <ZAlert v-if="message" tone="success">{{message}}</ZAlert><ZAlert v-if="error" tone="error" role="alert">{{error}}</ZAlert>
    <ZButton class="self-start" type="submit" :disabled="busy">{{busy?'正在保存…':'更新密码'}}</ZButton>
   </form>
  </section>
 </section>
</template>
