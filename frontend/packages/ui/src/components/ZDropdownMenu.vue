<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
withDefaults(defineProps<{ align?: 'start' | 'center' | 'end'; sideOffset?: number }>(), {
  align: 'end',
  sideOffset: 4,
})
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DropdownMenuRoot v-model:open="open">
    <DropdownMenuTrigger as-child><slot name="trigger" /></DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :align="align"
        :side-offset="sideOffset"
        class="z-50 min-w-40 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
