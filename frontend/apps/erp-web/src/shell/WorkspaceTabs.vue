<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ZContextMenu,
  ZContextMenuItem,
  ZContextMenuSeparator,
  ZDropdownMenu,
  ZDropdownMenuItem,
  ZChevronRight,
  ZIconButton,
  ZLayers3,
  ZX,
  ZTooltip,
} from '@ztx/ui'
import type { WorkspaceTab } from './workspace/workspace'

const props = defineProps<{
  tabs: WorkspaceTab[]
  activePath: string
  navCollapsed: boolean
}>()

const emit = defineEmits<{
  activate: [path: string]
  close: [path: string]
  'close-left': [path: string]
  'close-right': [path: string]
  'close-others': [path: string]
  'close-all': []
  'toggle-navigation': []
}>()

const tabsViewport = ref<HTMLElement | null>(null)
const hasOverflow = ref(false)

function updateOverflow() {
  const viewport = tabsViewport.value
  if (viewport) hasOverflow.value = viewport.scrollWidth > viewport.clientWidth + 1
}

function scrollActiveTab(behavior: 'auto' | 'smooth' = 'auto') {
  void nextTick(() => {
    tabsViewport.value
      ?.querySelector<HTMLElement>('.workspace-tab[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior })
    updateOverflow()
  })
}

watch(() => props.activePath, () => scrollActiveTab('smooth'))
watch(() => props.tabs.map(tab => tab.path + ':' + tab.title).join('|'), () => scrollActiveTab())

let resizeObserver: ResizeObserver | undefined
onMounted(() => {
  void nextTick(() => {
    updateOverflow()
    const viewport = tabsViewport.value
    if (viewport && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateOverflow)
      resizeObserver.observe(viewport)
      for (const child of Array.from(viewport.children)) resizeObserver.observe(child)
    }
  })
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <div class="flex min-w-0 flex-1 items-stretch">
    <div v-if="navCollapsed" class="flex h-ztx-topbar shrink-0 items-center pr-1">
      <ZIconButton label="展开导航栏" @click="emit('toggle-navigation')">
        <ZChevronRight :size="17" />
      </ZIconButton>
    </div>
    <nav
      ref="tabsViewport"
      class="workspace-tabs flex h-ztx-topbar min-h-ztx-topbar min-w-0 flex-1 items-stretch overflow-x-auto"
      aria-label="工作区标签"
      @scroll.passive="updateOverflow"
    >
      <ZContextMenu
        v-for="(tab, index) in tabs"
        :key="tab.path"
        :label="tab.title + ' 标签操作'"
      >
        <template #trigger>
          <div class="workspace-tab-item relative inline-flex min-h-11 min-w-28 max-w-44 flex-none items-stretch">
            <ZTooltip :text="tab.title">
              <button
                class="workspace-tab relative inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap border-b-2 border-b-transparent px-3 pr-8 text-ztx-body text-ztx-muted transition-colors hover:bg-ztx-surface-soft hover:text-ztx-text"
                :class="{ 'is-active': activePath === tab.path, 'border-b-ztx-primary font-medium text-ztx-primary-strong': activePath === tab.path }"
                :aria-current="activePath === tab.path ? 'page' : undefined"
                @click="emit('activate', tab.path)"
                @dblclick.stop.prevent="emit('toggle-navigation')"
              >
                <span class="min-w-0 truncate">{{ tab.title }}</span>
              </button>
            </ZTooltip>
            <button
              v-if="tab.closable"
              type="button"
              class="tab-close absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-border hover:text-ztx-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 active:bg-ztx-surface-soft"
              :aria-label="'关闭 ' + tab.title"
              @click.stop="emit('close', tab.path)"
            >
              <ZX :size="11" />
            </button>
          </div>
        </template>
        <ZContextMenuItem :disabled="!tab.closable" @select="emit('close', tab.path)">
          关闭当前标签
        </ZContextMenuItem>
        <ZContextMenuSeparator />
        <ZContextMenuItem
          :disabled="!tabs.slice(0, index).some(item => item.closable)"
          @select="emit('close-left', tab.path)"
        >
          关闭左侧标签
        </ZContextMenuItem>
        <ZContextMenuItem
          :disabled="!tabs.slice(index + 1).some(item => item.closable)"
          @select="emit('close-right', tab.path)"
        >
          关闭右侧标签
        </ZContextMenuItem>
        <ZContextMenuItem
          :disabled="!tabs.some((item, itemIndex) => itemIndex !== index && item.closable)"
          @select="emit('close-others', tab.path)"
        >
          关闭其他标签
        </ZContextMenuItem>
        <ZContextMenuSeparator />
        <ZContextMenuItem tone="danger" :disabled="!tabs.some(item => item.closable)" @select="emit('close-all')">
          关闭全部标签
        </ZContextMenuItem>
      </ZContextMenu>
    </nav>

    <div v-if="hasOverflow" class="flex h-ztx-topbar shrink-0 items-center pl-1">
      <ZDropdownMenu
        :label="'已打开的标签，' + tabs.length + ' 个'"
        align="end"
        :side-offset="8"
      >
        <template #trigger>
          <span class="relative inline-grid size-8 place-items-center" title="查看已打开的标签">
            <ZLayers3 :size="18" :stroke-width="1.8" />
            <span
              data-testid="workspace-tab-count"
              class="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-ztx-surface bg-ztx-primary px-1 text-[9px] font-semibold leading-none tabular-nums text-white"
            >
              {{ tabs.length }}
            </span>
          </span>
        </template>
        <div data-testid="workspace-tab-overview" class="w-72 max-w-[min(18rem,calc(100vw-1rem))] overflow-hidden">
          <div class="flex items-center justify-between gap-2 border-b border-ztx-border px-3 py-2">
            <strong class="text-ztx-body text-ztx-text">已打开的页面</strong>
            <span class="text-ztx-caption text-ztx-muted tabular-nums">{{ tabs.length }} 个</span>
          </div>
          <div class="max-h-[min(50dvh,22rem)] overflow-y-auto overscroll-contain py-1">
            <div v-for="tab in tabs" :key="tab.path" class="flex min-h-9 items-center gap-1 px-1.5" role="none">
              <ZDropdownMenuItem class="min-w-0 flex-1" @select="emit('activate', tab.path)">
                <span class="min-w-0 flex-1 truncate" :class="{ 'font-semibold text-ztx-primary-strong': activePath === tab.path }">
                  {{ tab.title }}
                </span>
                <span v-if="activePath === tab.path" class="ml-2 shrink-0 text-[10px] text-ztx-primary">当前</span>
              </ZDropdownMenuItem>
              <button
                v-if="tab.closable"
                type="button"
                class="grid size-7 shrink-0 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-border hover:text-ztx-text"
                :aria-label="'关闭 ' + tab.title"
                @click.stop="emit('close', tab.path)"
              >
                <ZX :size="12" />
              </button>
            </div>
          </div>
        </div>
      </ZDropdownMenu>
    </div>
  </div>
</template>

<style scoped>
.workspace-tabs { scrollbar-width: none; overscroll-behavior-x: contain; }
.workspace-tabs::-webkit-scrollbar { display: none; }
.workspace-tab { touch-action: manipulation; }
@media (pointer: coarse) {
  .workspace-tab { padding-right: 2.5rem; }
  .tab-close { width: 2.25rem; height: 2.25rem; }
}
</style>
