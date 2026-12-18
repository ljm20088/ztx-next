<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ZAlert, ZButton, ZEmptyState, ZFormField, ZInput, ZStatusTag, ZTable } from '@ztx/ui'
import { ApiRequestError, formatApiError, requestJson } from '../../shared/api'

type Tenant = { id: string; code: string; name: string; status: 'PENDING'|'PROVISIONING'|'ACTIVE'|'INACTIVE'|'FAILED'; databaseName: string; lastError: string|null }
const router=useRouter()
const tenants=ref<Tenant[]>([])
const code=ref('')
const name=ref('')
const setupToken=ref('')
const message=ref('')
const error=ref('')
const busy=ref(false)
const loadingList=ref(true)
const listLoadError=ref(false)

async function copySetupToken(){
 try{await navigator.clipboard.writeText(setupToken.value);message.value='初始化凭据已复制'}
 catch{error.value='无法访问剪贴板，请手动复制凭据'}
}

async function request<T>(path:string,method='GET',payload?:unknown):Promise<T>{
 try{
  return await requestJson<T>(path,{
   method,
   headers:payload===undefined?undefined:{'content-type':'application/json'},
   body:payload===undefined?undefined:JSON.stringify(payload),
  })
 }catch(cause){
  if(cause instanceof ApiRequestError&&cause.status===401)await router.replace('/platform/login')
  throw cause
 }
}
async function load(){
 loadingList.value=true
 listLoadError.value=false
 try{
  const data=await request<{items:Tenant[]}>('/api/v1/platform/tenants')
  tenants.value=data.items??[]
 }catch(cause){
  listLoadError.value=true
  throw cause
 }finally{
  loadingList.value=false
 }
}
async function createTenant(){
 error.value='';message.value='';setupToken.value=''
 const normalizedCode=code.value.trim()
 const normalizedName=name.value.trim()
 if(!/^[a-z][a-z0-9_-]{1,39}$/.test(normalizedCode)){error.value='租户编码需为 2–40 位小写字母、数字、下划线或连字符，且以字母开头。';return}
 if(normalizedName.length<2||normalizedName.length>160){error.value='租户名称长度必须为 2–160 个字符。';return}
 busy.value=true
 try{
  const result=await request<{setupToken?:string;tenant:Tenant}>('/api/v1/platform/tenants','POST',{code:code.value.trim(),name:name.value.trim()})
  setupToken.value=result.setupToken??''
  message.value=result.tenant.status==='ACTIVE'?'租户开通成功':'租户已存在，当前状态：'+result.tenant.status
  code.value='';name.value='';await load()
 }
 catch(cause){error.value=formatApiError(cause);await load().catch(()=>undefined)}
 finally{busy.value=false}
}
async function act(tenant:Tenant,action:'enable'|'disable'|'retry'){
 busy.value=true;error.value='';message.value='';setupToken.value=''
 try{
  const result=await request<{setupToken?:string}>('/api/v1/platform/tenants/'+tenant.id+'/'+action,'POST')
  setupToken.value=result.setupToken??'';message.value='操作成功';await load()
 }
 catch(cause){error.value=formatApiError(cause)}
 finally{busy.value=false}
}
function statusLabel(status:Tenant['status']){return ({PENDING:'待开通',PROVISIONING:'开通中',ACTIVE:'已启用',INACTIVE:'已停用',FAILED:'开通失败'})[status]}
onMounted(()=>{void load().catch(cause=>{error.value=formatApiError(cause)})})
</script>

<template>
 <section class="mx-auto w-full max-w-ztx-content text-ztx-text">
  <header class="mb-4 flex items-center justify-between gap-3">
   <div><h1 class="m-0 text-ztx-page-title">租户管理</h1><p class="mt-1.5 text-ztx-caption text-ztx-muted">由平台管理员创建和管理租户；每个租户使用独立 PostgreSQL 数据库。</p></div>
   <ZButton variant="secondary" @click="router.push('/platform/admin')">返回平台控制台</ZButton>
  </header>
  <ZAlert v-if="message" class="mb-3" tone="success">{{message}}</ZAlert><ZAlert v-if="error" class="mb-3" tone="error" role="alert">{{error}}</ZAlert>
  <section class="mb-4 rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
   <h2 class="mb-3 text-ztx-section-title font-semibold">开通租户</h2>
   <form class="grid grid-cols-[minmax(0,1fr)_1.5fr_auto] items-end gap-2.5 max-[900px]:grid-cols-1" novalidate @submit.prevent="createTenant">
    <ZFormField label="租户编码" field-id="tenant-code" required><ZInput id="tenant-code" v-model="code" required minlength="2" maxlength="40" pattern="[a-z][a-z0-9_\-]+" placeholder="例如：acme"/></ZFormField>
    <ZFormField label="租户名称" field-id="tenant-name" required><ZInput id="tenant-name" v-model="name" required minlength="2" maxlength="160" placeholder="企业或客户名称"/></ZFormField>
    <ZButton type="submit" :disabled="busy">创建并开通</ZButton>
   </form>
   <p class="mt-1.5 text-ztx-caption leading-relaxed text-ztx-muted">开通会创建独立数据库并执行初始化迁移。开通成功后会显示一次性租户管理员初始化凭据，请及时交付给租户管理员。</p>
   <div v-if="setupToken" class="mt-3 flex flex-wrap items-center gap-3 bg-ztx-surface-warm p-2.5 text-ztx-caption"><strong>租户管理员一次性初始化凭据（24 小时有效）</strong><code class="break-all font-mono">{{setupToken}}</code><ZButton variant="secondary" @click="copySetupToken">复制凭据</ZButton></div>
  </section>
  <section class="mb-4 rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
   <div class="mb-2 flex items-center justify-between gap-3"><h2 class="m-0 text-ztx-section-title font-semibold">租户列表</h2><ZButton variant="secondary" :disabled="busy||loadingList" @click="load">{{loadingList?'正在刷新…':'刷新'}}</ZButton></div>
   <ZTable>
    <thead><tr><th>租户编码</th><th>租户名称</th><th>状态</th><th>数据库</th><th>操作</th></tr></thead>
    <tbody>
     <tr v-if="loadingList"><td colspan="5"><ZEmptyState kind="loading" title="正在加载租户" description="正在读取平台租户清单。" /></td></tr>
     <tr v-else-if="listLoadError"><td colspan="5"><ZEmptyState kind="error" title="租户清单暂不可用" description="请检查上方错误信息，并重试读取。" /></td></tr>
     <template v-else>
      <tr v-for="tenant in tenants" :key="tenant.id">
       <td>{{tenant.code}}</td>
       <td>{{tenant.name}}</td>
       <td>
        <ZStatusTag :status="tenant.status" :label="statusLabel(tenant.status)" />
        <small v-if="tenant.lastError" class="mt-1 block max-w-[250px] break-words [overflow-wrap:anywhere] text-ztx-caption text-ztx-danger">{{tenant.lastError}}</small>
       </td>
       <td><code class="break-all font-mono">{{tenant.databaseName}}</code></td>
       <td class="whitespace-nowrap">
        <ZButton v-if="tenant.status==='ACTIVE'" variant="ghost" size="sm" :disabled="busy" @click="act(tenant,'disable')">停用</ZButton>
        <ZButton v-if="tenant.status==='INACTIVE'" variant="ghost" size="sm" :disabled="busy" @click="act(tenant,'enable')">启用</ZButton>
        <ZButton v-if="tenant.status==='FAILED'||tenant.status==='PROVISIONING'" variant="ghost" size="sm" :disabled="busy" @click="act(tenant,'retry')">重试开通</ZButton>
       </td>
      </tr>
      <tr v-if="tenants.length===0"><td colspan="5"><ZEmptyState kind="empty" title="暂无租户" description="创建并开通第一个租户后，将在这里显示。" /></td></tr>
     </template>
    </tbody>
   </ZTable>
  </section>
 </section>
</template>
