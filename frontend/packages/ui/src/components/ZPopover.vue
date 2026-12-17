<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
withDefaults(defineProps<{ label: string; contentLabel?: string; disabled?: boolean; align?: 'start' | 'center' | 'end'; side?: 'top' | 'right' | 'bottom' | 'left'; sideOffset?: number; contentClass?: string; triggerClass?: string }>(), {
  disabled: false,
  align: 'start',
  side: 'bottom',
  sideOffset: 8,
})
const open = defineModel<boolean>('open', { default: false })

// body Teleport 中的子级浮层属于当前交互上下文，不应被识别为外部点击。
function onInteractOutside(event: Event) {
  const originalEvent = (event as CustomEvent<{ originalEvent?: Event }>).detail?.originalEvent
  const target = originalEvent?.target
  if (target instanceof Element && target.closest('[data-ztx-overlay]')) {
    event.preventDefault()
  }
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        :aria-label="label"
        aria-haspopup="dialog"
        :aria-expanded="open"
        :disabled="disabled"
        :class="['inline-grid h-ztx-icon-button w-ztx-icon-button place-items-center rounded-ztx-sm border-0 bg-transparent text-ztx-text-secondary transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-ztx-surface active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:text-ztx-disabled-icon disabled:opacity-100', triggerClass]"
      >
        <slot name="trigger" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        role="dialog"
        data-ztx-overlay
        @interact-outside="onInteractOutside"
        :aria-label="contentLabel ?? label"
        :align="align"
        :side="side"
        :side-offset="sideOffset"
        :class="['z-[var(--ztx-layer-popover)] flex max-h-[min(70dvh,42rem)] w-[min(42rem,calc(100vw-2rem))] flex-col gap-3 overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-3 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none', contentClass]"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
