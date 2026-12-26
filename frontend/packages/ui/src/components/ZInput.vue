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
    class="ztx-input ztx-control-focus h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text transition-[border-color,box-shadow] placeholder:text-ztx-muted read-only:cursor-text read-only:select-text read-only:border-ztx-disabled-border read-only:bg-ztx-disabled-bg read-only:text-ztx-disabled-text disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
    :class="[
      invalid ? 'border-ztx-danger' : 'border-ztx-border-strong',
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

