<script setup lang="ts">
import { ContextMenuContent, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui'

defineProps<{ label: string }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <ContextMenuRoot v-model:open="open" :modal="false">
    <ContextMenuTrigger as-child>
      <slot name="trigger" />
    </ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent
        :aria-label="label"
        data-ztx-overlay
        class="z-[var(--ztx-layer-popover)] min-w-48 max-w-[calc(100vw-1rem)] rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <slot />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
