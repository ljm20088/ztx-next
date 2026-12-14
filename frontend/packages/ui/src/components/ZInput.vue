<script setup lang="ts">
import { ref } from 'vue'

withDefaults(defineProps<{
  modelValue?: string
  type?: string
  invalid?: boolean
}>(), {
  modelValue: '',
  type: 'text',
  invalid: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  valueChange: [value: string]
  input: [value: string]
  enter: []
}>()

const isFocused = ref(false)
let lastEmittedValue: string | undefined

function handleInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  lastEmittedValue = value
  emit('update:modelValue', value)
  emit('valueChange', value)
  emit('input', value)
}

function handleChange(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (value !== lastEmittedValue) handleInput(event)
}
defineOptions({ inheritAttrs: false })
</script>

<template>
  <input
    v-bind="$attrs"
    class="ztx-input h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text transition-colors placeholder:text-ztx-muted focus:border-ztx-primary focus:outline-none focus:ring-2 focus:ring-ztx-primary/15 disabled:cursor-not-allowed disabled:bg-ztx-surface-soft disabled:opacity-55"
    :class="invalid ? 'border-ztx-danger' : 'border-ztx-border-strong'"
    :type="type"
    :value="modelValue"
    :style="isFocused ? { borderColor: 'var(--ztx-primary)' } : undefined"
    :aria-invalid="invalid || undefined"
    @input="handleInput"
    @change="handleChange"
    @focus="isFocused = true"
    @blur="isFocused = false; handleChange"
    @keydown.enter.prevent="emit('enter')"
  />
</template>

<style scoped>
/* 明确接管输入框焦点样式，避免浏览器默认黑色轮廓或全局样式覆盖 ZTX 焦点状态。 */
.ztx-input:focus {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-primary) 15%, transparent);
}

.ztx-input:focus-visible {
  outline: none;
}
</style>
