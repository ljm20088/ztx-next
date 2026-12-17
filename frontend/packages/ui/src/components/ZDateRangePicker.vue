<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ZDatePicker from './ZDatePicker.vue'
import type { DateRange } from '../date'

const props = withDefaults(defineProps<{
  modelValue?: DateRange
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  invalid?: boolean
  clearable?: boolean
}>(), {
  modelValue: () => ({ start: '', end: '' }),
  disabled: false,
  required: false,
  invalid: false,
  clearable: false,
})
const emit = defineEmits<{
  'update:modelValue': [value: DateRange]
  valueChange: [value: DateRange]
  validationChange: [invalid: boolean]
}>()
const draft = ref<DateRange>({ start: props.modelValue.start ?? '', end: props.modelValue.end ?? '' })
const invalidEndpoints = ref({ start: false, end: false })
const start = computed(() => draft.value.start)
const end = computed(() => draft.value.end)
watch(() => props.modelValue, value => {
  draft.value = { start: value.start ?? '', end: value.end ?? '' }
  // 外部重置或切换筛选条件时，不能把旧输入的端点错误状态带到新值。
  invalidEndpoints.value = { start: false, end: false }
}, { deep: true })
const rangeOrderInvalid = computed(() => !!start.value && !!end.value && start.value > end.value)
const rangeInvalid = computed(() => props.invalid || invalidEndpoints.value.start || invalidEndpoints.value.end || rangeOrderInvalid.value)
watch(rangeInvalid, invalid => emit('validationChange', invalid), { immediate: true })
function setEndpointValidation(which: 'start' | 'end', invalid: boolean) {
  invalidEndpoints.value = { ...invalidEndpoints.value, [which]: invalid }
}
function update(which: 'start' | 'end', value: string) {
  const next = { ...draft.value, [which]: value }
  draft.value = next
  if (rangeOrderInvalid.value) return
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
      :clearable="clearable"
      :invalid="rangeInvalid"
      aria-label="开始日期"
      placeholder="开始日期"
      class="min-w-0 flex-1"
      @update:model-value="update('start', $event)"
      @validation-change="setEndpointValidation('start', $event)"
    />
    <span class="shrink-0 text-ztx-muted" aria-hidden="true">至</span>
    <ZDatePicker
      :model-value="end"
      :min="start || min"
      :max="max"
      :disabled="disabled"
      :required="required"
      :clearable="clearable"
      :invalid="rangeInvalid"
      aria-label="结束日期"
      placeholder="结束日期"
      class="min-w-0 flex-1"
      @update:model-value="update('end', $event)"
      @validation-change="setEndpointValidation('end', $event)"
    />
  </div>
</template>
