<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { ZButton } from '@ztx/ui'
import { modules, type Feature } from '../navigation'

const activeModule = ref('purchase')
const activeCategory = ref('purchase-daily')
const menuOpen = ref(false)
const hoverModule = computed(() => modules.find(item => item.id === activeModule.value) ?? modules[0]!)
const category = computed(() => hoverModule.value.categories.find(item => item.id === activeCategory.value) ?? hoverModule.value.categories[0]!)
let menuCloseTimer: ReturnType<typeof setTimeout> | undefined

const emit = defineEmits<{ 'feature-selected': [feature: Feature] }>()

function cancelMenuClose() {
  if (menuCloseTimer) {
    clearTimeout(menuCloseTimer)
    menuCloseTimer = undefined
  }
}

function scheduleMenuClose() {
  cancelMenuClose()
  menuCloseTimer = setTimeout(() => {
    menuOpen.value = false
    menuCloseTimer = undefined
  }, 120)
}

function selectModule(id: string) {
  cancelMenuClose()
  activeModule.value = id
  activeCategory.value = modules.find(item => item.id === id)?.categories[0]?.id ?? ''
  menuOpen.value = true
}

function openFeature(feature: Feature) {
  cancelMenuClose()
  menuOpen.value = false
  emit('feature-selected', feature)
}
</script>

<template>
  <aside
    class="sidebar w-[var(--ztx-sidebar-width)] shrink-0 border-r border-[var(--ztx-border)] bg-[var(--ztx-rail)] px-[9px] py-3 max-[900px]:w-[190px] max-[680px]:w-[120px]"
    aria-label="模块导航"
    @mouseenter="cancelMenuClose"
    @mouseleave="scheduleMenuClose"
  >
    <ZButton
      v-for="item in modules"
      :key="item.id"
      variant="ghost"
      class="module-button !flex !h-9 !w-full !justify-start !rounded-[5px] !px-[11px] !py-0 !text-left !text-[14px] !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)]"
      :class="{ '!bg-[var(--ztx-surface)] !font-semibold !text-[var(--ztx-primary)]': activeModule === item.id }"
      @hover="selectModule(item.id)"
      @focus="selectModule(item.id)"
      @click="selectModule(item.id)"
    >
      <span class="module-dot size-[6px] shrink-0 rounded-full bg-current opacity-55"></span>
      {{ item.label }}
      <ChevronRight :size="14" class="ml-auto" />
    </ZButton>
  </aside>

  <div
    v-if="menuOpen"
    class="nav-popovers absolute left-[calc(var(--ztx-sidebar-width)-1px)] top-3 z-20 flex items-start drop-shadow-[0_12px_24px_rgba(53,39,25,0.12)] max-[900px]:left-[189px] max-[680px]:left-[119px]"
    @mouseenter="cancelMenuClose"
    @mouseleave="scheduleMenuClose"
  >
    <div class="category-popover min-h-[120px] w-[184px] rounded-[6px] border border-[var(--ztx-border)] bg-[var(--ztx-surface)] p-2" aria-label="二级菜单">
      <div class="popover-heading mb-[5px] border-b border-[var(--ztx-border)] px-2 pb-[9px] pt-[7px] text-[11px] text-[var(--ztx-muted)]">{{ hoverModule.label }}</div>
      <ZButton
        v-for="item in hoverModule.categories"
        :key="item.id"
        variant="ghost"
        class="category-button !flex !min-h-[34px] !w-full !justify-between !rounded !px-[9px] !py-0 !text-left !text-[12px] !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)] hover:!text-[var(--ztx-primary)]"
        :class="{ '!bg-[var(--ztx-surface-warm)] !font-semibold !text-[var(--ztx-primary)]': activeCategory === item.id }"
        @hover="activeCategory = item.id"
        @focus="activeCategory = item.id"
        @click="activeCategory = item.id"
      >
        {{ item.label }}<ChevronRight :size="14" />
      </ZButton>
    </div>
    <div class="feature-popover ml-[5px] min-h-[120px] w-[194px] rounded-[6px] border border-[var(--ztx-border)] bg-[var(--ztx-surface)] p-2" aria-label="三级菜单">
      <div class="popover-heading mb-[5px] border-b border-[var(--ztx-border)] px-2 pb-[9px] pt-[7px] text-[11px] text-[var(--ztx-muted)]">{{ category.label }}</div>
      <ZButton
        v-for="feature in category.features"
        :key="feature.path"
        variant="ghost"
        class="feature-button !flex !min-h-[34px] !w-full !justify-between !rounded !px-[9px] !py-0 !text-left !text-[12px] !text-[var(--ztx-text-secondary)] hover:!bg-[var(--ztx-surface-soft)] hover:!text-[var(--ztx-primary)]"
        @click="openFeature(feature)"
      >
        {{ feature.label }}<ChevronRight :size="13" />
      </ZButton>
    </div>
  </div>
</template>
