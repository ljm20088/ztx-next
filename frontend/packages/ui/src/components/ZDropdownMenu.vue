<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
withDefaults(defineProps<{ label: string; disabled?: boolean; align?: 'start' | 'center' | 'end'; sideOffset?: number }>(), {
  disabled: false,
  align: 'end',
  sideOffset: 4,
})
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <button type="button" :aria-label="label" aria-haspopup="menu" :aria-expanded="open" :disabled="disabled" :title="label" class="inline-grid h-[30px] w-[30px] place-items-center rounded-ztx-sm border-0 bg-transparent text-ztx-text-secondary hover:bg-ztx-surface-warm hover:text-ztx-primary-strong disabled:opacity-40">
        <slot name="trigger" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :align="align"
        :side-offset="sideOffset"
        class="z-[var(--ztx-layer-popover)] min-w-40 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
