<script setup lang="ts">
import { ContextMenuItem } from 'reka-ui'

withDefaults(defineProps<{ disabled?: boolean; tone?: 'default' | 'danger' }>(), {
  disabled: false,
  tone: 'default',
})
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <ContextMenuItem
    :disabled="disabled"
    :class="[
      'ztx-focus-ring flex min-h-10 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left text-ztx-body transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:text-ztx-disabled-text data-[disabled]:opacity-100',
      tone === 'danger'
        ? 'text-ztx-danger data-[highlighted]:bg-ztx-danger-soft data-[highlighted]:text-ztx-danger'
        : 'text-ztx-text data-[highlighted]:bg-ztx-surface-warm data-[highlighted]:text-ztx-primary-strong',
    ]"
    @select="emit('select')"
  >
    <slot />
  </ContextMenuItem>
</template>
