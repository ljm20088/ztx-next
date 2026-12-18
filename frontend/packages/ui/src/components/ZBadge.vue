<script setup lang="ts">
withDefaults(defineProps<{
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
  size?: 'sm' | 'md'
  dot?: boolean
}>(), {
  tone: 'neutral',
  size: 'sm',
  dot: false,
})
</script>

<template>
  <span
    class="ztx-badge inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border font-medium leading-none"
    :class="[
      size === 'sm' ? 'min-h-5 px-2 py-1 text-ztx-caption' : 'min-h-6 px-2.5 py-1 text-ztx-body',
      {
        'border-ztx-border bg-ztx-surface-soft text-ztx-text-secondary': tone === 'neutral',
        'border-ztx-border bg-ztx-accent-soft text-ztx-primary-strong': tone === 'info',
        'border-ztx-success/30 bg-ztx-success-soft text-ztx-success-text': tone === 'success',
        'border-ztx-warning/30 bg-ztx-warning-soft text-ztx-warning-text': tone === 'warning',
        'border-ztx-danger/30 bg-ztx-danger-soft text-ztx-danger-text': tone === 'danger',
      },
    ]"
  >
    <span v-if="dot" aria-hidden="true" class="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
    <slot />
  </span>
</template>
