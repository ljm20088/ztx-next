<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
withDefaults(defineProps<{
  label: string
  disabled?: boolean
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
  sideOffset?: number
  triggerClass?: string
}>(), {
  disabled: false,
  align: 'end',
  side: 'bottom',
  sideOffset: 4,
})
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :aria-label="label"
        aria-haspopup="menu"
        :aria-expanded="open"
        :disabled="disabled"
        :class="[
          'inline-grid h-ztx-icon-button w-ztx-icon-button place-items-center rounded-ztx-sm border-0 bg-transparent text-ztx-text-secondary transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary-strong ztx-focus-ring active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:text-ztx-disabled-icon disabled:opacity-100',
          triggerClass,
        ]"
      >
        <slot name="trigger" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :align="align"
        :side="side"
        :side-offset="sideOffset"
        data-ztx-overlay
        class="z-[var(--ztx-layer-popover)] max-h-[min(70dvh,42rem)] max-w-[calc(100vw-1rem)] min-w-40 overflow-y-auto overscroll-contain rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
