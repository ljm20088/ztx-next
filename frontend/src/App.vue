<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import ModuleNavigation from './components/ModuleNavigation.vue'
import RuntimeOverview from './components/RuntimeOverview.vue'
import WorkspaceHeader from './components/WorkspaceHeader.vue'
import type { Feature } from './navigation'

type WorkspaceTab = { title: string; path: string; closable: boolean }

const tabs = ref<WorkspaceTab[]>([
  { title: '工作台', path: '/workspace', closable: false },
  { title: '采购订单', path: '/purchase/orders', closable: true }
])
const activePath = ref('/purchase/orders')
const metadataState = ref('正在连接 Server Runtime…')
const metadataOk = ref(false)

function openFeature(feature: Feature) {
  activePath.value = feature.path
  if (!tabs.value.some(tab => tab.path === feature.path)) {
    tabs.value.push({ title: feature.label, path: feature.path, closable: true })
  }
}

function closeTab(path: string) {
  const index = tabs.value.findIndex(tab => tab.path === path)
  if (index < 0 || !tabs.value[index]?.closable) return
  tabs.value.splice(index, 1)
  if (activePath.value === path) activePath.value = tabs.value[Math.max(0, index - 1)]?.path ?? '/workspace'
}

onMounted(async () => {
  try {
    const response = await fetch('/api/v1/metadata/purchase_order')
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const payload = await response.json()
    metadataOk.value = payload.valid === true
    metadataState.value = metadataOk.value ? '采购订单元数据已加载' : '采购订单元数据验证失败'
  } catch {
    metadataState.value = 'Server Runtime 尚未就绪'
  }
})
</script>

<template>
  <div class="shell min-h-screen bg-[var(--ztx-page)]">
    <WorkspaceHeader
      :tabs="tabs"
      :active-path="activePath"
      @update:active-path="activePath = $event"
      @close-tab="closeTab"
    />
    <div class="workspace-body relative flex min-h-[calc(100vh-var(--ztx-topbar-height))]">
      <ModuleNavigation @feature-selected="openFeature" />
      <main class="main-content min-w-0 flex-1 px-[22px] py-[18px] max-[680px]:p-[15px]">
        <div class="page-toolbar flex items-center justify-between text-[12px] text-[var(--ztx-muted)]">
          <div class="breadcrumb flex items-center gap-[7px]">采购管理 <ChevronRight :size="12" /> 日常作业 <ChevronRight :size="12" /> 采购订单</div>
          <div class="page-actions flex items-center gap-[7px]"><span class="status-dot inline-block size-[7px] rounded-full bg-[var(--ztx-success)]"></span> 原型工作区</div>
        </div>
        <RuntimeOverview :metadata-ok="metadataOk" :metadata-state="metadataState" />
      </main>
    </div>
  </div>
</template>
