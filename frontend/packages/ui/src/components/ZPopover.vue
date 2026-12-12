<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
withDefaults(defineProps<{ align?: 'start' | 'center' | 'end'; side?: 'top' | 'right' | 'bottom' | 'left'; sideOffset?: number }>(), {
  align: 'start',
  side: 'bottom',
  sideOffset: 8,
})
const props = defineProps
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child><slot name="trigger" /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :align="align"
        :side="side"
        :side-offset="sideOffset"
        class="z-50 flex max-h-[min(70vh,42rem)] w-[min(42rem,calc(100vw-2rem))] flex-col gap-3 overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-3 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
