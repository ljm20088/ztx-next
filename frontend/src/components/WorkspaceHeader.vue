<script setup lang="ts">
import { Bell, Command, Maximize2, UserRound, X } from 'lucide-vue-next'
import { ZButton } from '@ztx/ui'

type WorkspaceTab = { title: string; path: string; closable: boolean }

defineProps<{
  tabs: WorkspaceTab[]
  activePath: string
}>()

const emit = defineEmits<{
  'update:activePath': [path: string]
  'close-tab': [path: string]
}>()
</script>

<template>
  <header class="topbar flex h-[var(--ztx-topbar-height)] items-center gap-3 border-b border-[var(--ztx-border)] bg-[var(--ztx-surface)] pr-[14px]">
    <div class="brand flex h-full w-[270px] shrink-0 basis-[270px] items-center gap-[9px] border-r border-[var(--ztx-border)] px-[15px] max-[900px]:w-[190px] max-[900px]:basis-[190px] max-[680px]:w-[110px] max-[680px]:basis-[110px]">
      <span class="brand-mark grid size-[25px] place-items-center rounded-[6px] bg-[var(--ztx-primary)] text-white"><Command :size="17" /></span>
      <strong class="text-[19px] tracking-[.3px]">ZTX</strong>
      <span class="brand-subtitle ml-[2px] text-[12px] text-[var(--ztx-muted)] max-[680px]:hidden">企业工作区</span>
    </div>
    <nav class="tabs flex h-full min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto" aria-label="工作区标签">
      <ZButton
        v-for="tab in tabs"
        :key="tab.path"
        variant="ghost"
        class="tab !h-full !shrink-0 !rounded-none !border-0 !border-b-2 !border-b-transparent !px-[14px] !py-0 !text-[var(--ztx-text-secondary)]"
        :class="{ '!border-b-[var(--ztx-primary)] !bg-[var(--ztx-surface-warm)] !font-semibold !text-[var(--ztx-primary)]': activePath === tab.path }"
        @click="emit('update:activePath', tab.path)"
      >
        {{ tab.title }}
        <X v-if="tab.closable" :size="13" class="tab-close opacity-55 hover:opacity-100" aria-label="关闭标签" @click.stop="emit('close-tab', tab.path)" />
      </ZButton>
    </nav>
    <div class="top-actions flex gap-[5px]">
      <ZButton variant="ghost" class="!size-[30px] !rounded-[5px] !p-0 !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)]" aria-label="全屏"><Maximize2 :size="16" /></ZButton>
      <ZButton variant="ghost" class="!size-[30px] !rounded-[5px] !p-0 !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)]" aria-label="通知"><Bell :size="16" /></ZButton>
      <ZButton variant="ghost" class="!size-[30px] !rounded-[5px] !p-0 !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)]" aria-label="用户"><UserRound :size="16" /></ZButton>
    </div>
  </header>
</template>
