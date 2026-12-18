<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <DropdownMenuItem
    :disabled="disabled"
    class="ztx-focus-ring flex min-h-8 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left text-ztx-body transition-colors data-[highlighted]:bg-ztx-surface-warm data-[highlighted]:text-ztx-primary-strong data-[disabled]:cursor-not-allowed data-[disabled]:text-ztx-disabled-text data-[disabled]:opacity-100"
    @select="emit('select')"
  >
    <slot />
  </DropdownMenuItem>
</template>
