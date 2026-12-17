<script setup lang="ts">
import ZTooltip from './ZTooltip.vue'
withDefaults(defineProps<{
  label: string
  disabled?: boolean
  buttonClass?: string
  hasPopup?: 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | 'true' | 'false'
  expanded?: boolean
}>(), {
  disabled: false,
  expanded: false,
})
defineEmits<{ click: [event: MouseEvent] }>()
</script>
<template>
  <ZTooltip :text="label">
    <button
      :class="['ztx-icon-button inline-grid h-ztx-icon-button w-ztx-icon-button place-items-center rounded-ztx-sm border-0 bg-transparent text-ztx-text-secondary transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-ztx-surface active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:text-ztx-disabled-icon disabled:opacity-100', buttonClass]"
      type="button"
      :aria-label="label"
      :aria-haspopup="hasPopup"
      :aria-expanded="hasPopup ? expanded : undefined"
      :disabled="disabled"
      @click="$emit('click', $event)"
    >
      <slot />
    </button>
  </ZTooltip>
</template>
