<script setup lang="ts">
import ZTooltip from './ZTooltip.vue'
withDefaults(defineProps<{
  label: string
  disabled?: boolean
  buttonClass?: string
  tabindex?: number
  size?: 'default' | 'compact'
  hasPopup?: 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | 'true' | 'false'
  expanded?: boolean
}>(), {
  disabled: false,
  size: 'default',
  expanded: false,
})
defineEmits<{ click: [event: MouseEvent] }>()
</script>
<template>
  <ZTooltip :text="label">
    <button
      :class="[
        'ztx-icon-button ztx-focus-ring inline-grid h-ztx-icon-button w-ztx-icon-button place-items-center rounded-ztx-sm border-0 bg-transparent text-ztx-text-secondary transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary-strong active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:text-ztx-disabled-icon disabled:opacity-100',
        size === 'compact' && 'ztx-icon-button--compact',
        buttonClass,
      ]"
      type="button"
      :aria-label="label"
      :aria-haspopup="hasPopup"
      :aria-expanded="hasPopup ? expanded : undefined"
      :disabled="disabled"
      :tabindex="tabindex"
      @click="$emit('click', $event)"
    >
      <slot />
    </button>
  </ZTooltip>
</template>

<style scoped>
.ztx-icon-button :deep(svg) {
  inline-size: var(--ztx-icon-size-md);
  block-size: var(--ztx-icon-size-md);
}
.ztx-icon-button--compact {
  inline-size: 28px;
  block-size: 28px;
}
.ztx-icon-button--compact :deep(svg) {
  inline-size: 12px;
  block-size: 12px;
}
@media (pointer: coarse) {
  .ztx-icon-button--compact {
    inline-size: 36px;
    block-size: 36px;
  }
}
</style>

