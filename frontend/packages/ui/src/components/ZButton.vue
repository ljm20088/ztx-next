<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  loading?: boolean
  type?: 'button' | 'submit' | 'reset'
}>(), {
  variant: 'primary',
  size: 'md',
  disabled: false,
  loading: false,
  type: 'button',
})
</script>

<template>
  <button
    class="ztx-button inline-flex items-center justify-center gap-2 rounded-ztx-sm border border-transparent px-3 text-ztx-body font-semibold transition-[background-color,box-shadow,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-ztx-surface active:translate-y-px disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100 disabled:active:translate-y-0"
    :class="[
      'is-' + variant,
      'size-' + size,
      size === 'sm' ? 'h-ztx-control-sm px-2.5' : '',
      size === 'md' ? 'h-ztx-control px-3' : '',
      size === 'lg' ? 'h-ztx-control-lg px-4' : '',
      variant === 'primary' ? 'bg-ztx-primary text-ztx-on-primary hover:bg-ztx-primary-hover' : '',
      variant === 'secondary' ? 'border-ztx-border-strong bg-ztx-surface text-ztx-text hover:bg-ztx-surface-warm' : '',
      variant === 'ghost' ? 'bg-transparent text-ztx-text-secondary hover:bg-ztx-surface-soft' : '',
      variant === 'danger' ? 'bg-ztx-danger text-white hover:bg-ztx-danger/90' : '',
    ]"
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
  >
    <span
      v-if="loading"
      aria-hidden="true"
      class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
    />
    <slot />
  </button>
</template>
