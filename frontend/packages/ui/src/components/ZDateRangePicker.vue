<script setup lang="ts">
import { computed } from 'vue'
import ZDatePicker from './ZDatePicker.vue'
import { isIsoDate, type DateRange } from '../date'

const props = withDefaults(defineProps<{
  modelValue?: DateRange
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  invalid?: boolean
}>(), {
  modelValue: () => ({ start: '', end: '' }),
  disabled: false,
  required: false,
  invalid: false,
})
const emit = defineEmits<{
  'update:modelValue': [value: DateRange]
  valueChange: [value: DateRange]
}>()
const start = computed(() => props.modelValue.start ?? '')
const end = computed(() => props.modelValue.end ?? '')
const rangeInvalid = computed(() => props.invalid || (!!start.value && !!end.value && start.value > end.value))
function update(which: 'start' | 'end', value: string) {
  const next = { start: start.value, end: end.value, [which]: value }
  if (next.start && next.end && (!isIsoDate(next.start) || !isIsoDate(next.end) || next.start > next.end)) return
  emit('update:modelValue', next)
  emit('valueChange', next)
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-2" role="group" aria-label="日期范围">
    <ZDatePicker
      :model-value="start"
      :min="min"
      :max="end || max"
      :disabled="disabled"
      :required="required"
      :invalid="rangeInvalid"
      aria-label="开始日期"
      placeholder="开始日期"
      class="min-w-0 flex-1"
      @update:model-value="update('start', $event)"
    />
    <span class="shrink-0 text-ztx-muted" aria-hidden="true">至</span>
    <ZDatePicker
      :model-value="end"
      :min="start || min"
      :max="max"
      :disabled="disabled"
      :required="required"
      :invalid="rangeInvalid"
      aria-label="结束日期"
      placeholder="结束日期"
      class="min-w-0 flex-1"
      @update:model-value="update('end', $event)"
    />
  </div>
</template>
