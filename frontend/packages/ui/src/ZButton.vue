<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const emit = defineEmits<{
  hover: [event: MouseEvent]
  focus: [event: FocusEvent]
}>()

withDefaults(defineProps<{
  variant?: 'default' | 'ghost'
  type?: 'button' | 'submit' | 'reset'
}>(), {
  variant: 'default',
  type: 'button'
})
</script>

<template>
  <button
    v-bind="$attrs"
    :type="type"
    @mouseenter="emit('hover', $event)"
    @focus="emit('focus', $event)"
    class="inline-flex items-center justify-center gap-2 rounded px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
    :class="variant === 'ghost'
      ? 'bg-transparent text-inherit hover:bg-[var(--ztx-surface-soft)]'
      : 'border border-[var(--ztx-border)] bg-[var(--ztx-surface)] text-[var(--ztx-text)] hover:bg-[var(--ztx-surface-soft)]'"
  >
    <slot />
  </button>
</template>
