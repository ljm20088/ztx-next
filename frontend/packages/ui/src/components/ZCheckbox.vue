<script setup lang="ts">
withDefaults(defineProps<{
  disabled?: boolean
  invalid?: boolean
  ariaLabel?: string
}>(), {
  disabled: false,
  invalid: false,
})
const model = defineModel<boolean>({ default: false })
</script>

<template>
  <label class="ztx-checkbox inline-flex min-h-ztx-control-sm min-w-0 cursor-pointer items-center gap-2 text-ztx-body text-ztx-text-secondary" :class="{ 'cursor-not-allowed text-ztx-disabled-text': disabled }">
    <input
      v-model="model"
      type="checkbox"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :disabled="disabled"
      class="ztx-checkbox-input focus-visible:ring-offset-2 focus-visible:ring-offset-ztx-surface"
      :class="{ 'outline outline-1 outline-ztx-danger': invalid }"
    >
    <span v-if="$slots.default" class="min-w-0"><slot /></span>
  </label>
</template>
