<script setup lang="ts">
withDefaults(defineProps<{
  value: string
  name?: string
  disabled?: boolean
  invalid?: boolean
  ariaLabel?: string
}>(), {
  disabled: false,
  invalid: false,
})
const model = defineModel<string>({ default: '' })
</script>

<template>
  <label class="ztx-radio inline-flex min-h-ztx-control-sm min-w-0 cursor-pointer items-center gap-2 text-ztx-body text-ztx-text-secondary" :class="{ 'cursor-not-allowed opacity-50': disabled }">
    <input
      type="radio"
      :name="name"
      :value="value"
      :checked="model === value"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :disabled="disabled"
      class="h-4 w-4 shrink-0 cursor-pointer accent-ztx-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-ztx-surface disabled:cursor-not-allowed"
      @change="model = value"
    >
    <span v-if="$slots.default" class="min-w-0"><slot /></span>
  </label>
</template>
