<script setup lang="ts">
withDefaults(defineProps<{
  modelValue?: string
  type?: string
  invalid?: boolean
  showStepper?: boolean
}>(), {
  modelValue: '',
  type: 'text',
  invalid: false,
  showStepper: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  valueChange: [value: string]
  input: [value: string]
  enter: []
}>()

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
    class="ztx-input h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text transition-[border-color,box-shadow] placeholder:text-ztx-muted focus:border-ztx-primary focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
    :class="[
      invalid ? 'border-ztx-danger focus:border-ztx-danger' : 'border-ztx-border-strong',
      { 'tabular-nums': type === 'date' || type === 'number' },
      type === 'number' ? 'ztx-input-number' : '',
    ]"
    :data-show-stepper="showStepper ? 'true' : undefined"
    :type="type"
    :value="modelValue"
    :aria-invalid="invalid || undefined"
    @input="handleInput"
    @change="handleChange"
    @blur="handleChange"
    @keydown.enter.prevent="emit('enter')"
  />
</template>

<style scoped>
/* 明确接管输入框焦点样式，避免浏览器默认黑色轮廓或全局样式覆盖 ZTX 焦点状态。 */
.ztx-input:focus:not([aria-invalid="true"]),
.ztx-input:focus-visible:not([aria-invalid="true"]) {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-primary) 15%, transparent);
}

.ztx-input[aria-invalid="true"]:focus,
.ztx-input[aria-invalid="true"]:focus-visible {
  outline: none;
  border-color: var(--ztx-danger);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-danger) 18%, transparent);
}
</style>
