<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ZButton, ZDatePicker, ZDateRangePicker, ZInput, ZLinkSelect, ZSelect, ZX as X, getDateRangeForPreset, type DateRange, type DateRangePreset, type ZLinkOption } from '@ztx/ui'
import { numberInputStep, type RuntimeField } from '../metadata'
import { documentClient } from '../document-client'
import type { FilterCondition, FilterGroup, FilterNode } from '../filter-query'

defineOptions({ name: 'FilterBuilder' })
const props = withDefaults(defineProps<{
  modelValue: FilterGroup
  fields: RuntimeField[]
  depth?: number
}>(), { depth: 0 })
const emit = defineEmits<{ 'update:modelValue': [value: FilterGroup] }>()
const isRoot = computed(() => props.depth === 0)
const advancedOpen = ref(false)
const customRangeOpen = ref<Record<number, boolean>>({})
const customRanges = ref<Record<number, DateRange>>({})
const customRangeInvalid = ref<Record<number, boolean>>({})
const linkOptions = ref<Record<number, ZLinkOption[]>>({})
const linkLabels = ref<Record<number, string>>({})
const linkLoading = ref<Record<number, boolean>>({})
const linkRequestGeneration: Record<number, number> = {}
function updateGroup(patch: Partial<FilterGroup>) {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}
function updateNode(index: number, node: FilterNode) {
  const children = [...props.modelValue.children]
  children[index] = node
  updateGroup({ children })
}
function removeNode(index: number) {
  updateGroup({ children: props.modelValue.children.filter((_, current) => current !== index) })
}
function addCondition() {
  const field = props.fields.find(item => item.type !== 'table')
  updateGroup({
    children: [...props.modelValue.children, {
      type: 'condition',
      field: field?.name ?? '',
      operator: operators(field)[0]?.value ?? 'eq',
      value: '',
    }],
  })
}
function addGroup() {
  updateGroup({ logic: 'or', children: [...props.modelValue.children, { type: 'group', logic: 'and', children: [] }] })
}
function patchCondition(index: number, patch: Partial<FilterCondition>) {
  const current = props.modelValue.children[index]
  if (current?.type !== 'condition') return
  updateNode(index, { ...current, ...patch })
}
function fieldFor(node: FilterCondition) {
  return props.fields.find(field => field.name === node.field)
}
function operators(field?: RuntimeField) {
  switch (field?.type) {
    case 'link': return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'is_set', label: '有值' }, { value: 'is_not_set', label: '无值' }]
    case 'select': return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'is_set', label: '有值' }, { value: 'is_not_set', label: '无值' }]
    case 'date': case 'money': case 'quantity': case 'decimal':
      return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'gt', label: '大于' }, { value: 'gte', label: '大于等于' }, { value: 'lt', label: '小于' }, { value: 'lte', label: '小于等于' }, { value: 'is_set', label: '有值' }, { value: 'is_not_set', label: '无值' }]
    default:
      return [{ value: 'contains', label: '包含' }, { value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'starts_with', label: '开头为' }, { value: 'ends_with', label: '结尾为' }, { value: 'is_set', label: '有值' }, { value: 'is_not_set', label: '无值' }]
  }
}
function changeField(index: number, fieldName: string) {
  const field = props.fields.find(item => item.name === fieldName)
  const operator = operators(field)[0]?.value ?? 'eq'
  linkRequestGeneration[index] = (linkRequestGeneration[index] ?? 0) + 1
  const labels = { ...linkLabels.value }
  delete labels[index]
  linkLabels.value = labels
  const options = { ...linkOptions.value }
  delete options[index]
  linkOptions.value = options
  patchCondition(index, { field: fieldName, operator, value: '' })
}
const datePresetOptions: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: '今天' },
  { value: 'yesterday', label: '昨天' },
  { value: 'this_week', label: '本周' },
  { value: 'last_week', label: '上周' },
  { value: 'this_month', label: '本月' },
  { value: 'last_month', label: '上月' },
  { value: 'last_7_days', label: '近 7 天' },
  { value: 'last_30_days', label: '近 30 天' },
]
function valueInputType(field?: RuntimeField) {
  if (['money', 'quantity', 'decimal'].includes(field?.type ?? '')) return 'number'
  return 'text'
}
function applyDatePreset(index: number, preset: DateRangePreset) {
  const current = props.modelValue.children[index]
  if (current?.type !== 'condition' || fieldFor(current)?.type !== 'date') return
  const range = getDateRangeForPreset(preset)
  // Given 用户在日期条件中选择一个相对日期快捷项，When 转换为查询条件，Then 以嵌套 AND 组保留闭区间语义。
  updateNode(index, {
    type: 'group',
    logic: 'and',
    children: [
      { type: 'condition', field: current.field, operator: 'gte', value: range.start },
      { type: 'condition', field: current.field, operator: 'lte', value: range.end },
    ],
  })
}
function updateCustomRange(index: number, range: DateRange) {
  customRanges.value = { ...customRanges.value, [index]: range }
}
function setCustomRangeValidation(index: number, invalid: boolean) {
  customRangeInvalid.value = { ...customRangeInvalid.value, [index]: invalid }
}
function applyCustomRange(index: number) {
  const current = props.modelValue.children[index]
  const range = customRanges.value[index]
  if (customRangeInvalid.value[index] || current?.type !== 'condition' || fieldFor(current)?.type !== 'date' || !range?.start || !range?.end) return
  // Given 用户输入自定义日期区间，When 应用区间，Then 仍保存为同字段嵌套 AND 闭区间。
  updateNode(index, {
    type: 'group',
    logic: 'and',
    children: [
      { type: 'condition', field: current.field, operator: 'gte', value: range.start },
      { type: 'condition', field: current.field, operator: 'lte', value: range.end },
    ],
  })
  customRangeOpen.value = { ...customRangeOpen.value, [index]: false }
}
function updateValue(index: number, value: string) {
  linkRequestGeneration[index] = (linkRequestGeneration[index] ?? 0) + 1
  patchCondition(index, { value })
  if (!value) {
    const labels = { ...linkLabels.value }
    delete labels[index]
    linkLabels.value = labels
  }
}
async function searchLink(index: number, target: string, query: string) {
  if (!target) return
  const generation = (linkRequestGeneration[index] ?? 0) + 1
  linkRequestGeneration[index] = generation
  linkLoading.value = { ...linkLoading.value, [index]: true }
  try {
    const result = await documentClient.searchReferences(target, query)
    if (linkRequestGeneration[index] === generation) {
      linkOptions.value = { ...linkOptions.value, [index]: result.items }
    }
  } catch {
    if (linkRequestGeneration[index] === generation) {
      linkOptions.value = { ...linkOptions.value, [index]: [] }
    }
  } finally {
    if (linkRequestGeneration[index] === generation) {
      linkLoading.value = { ...linkLoading.value, [index]: false }
    }
  }
}
function selectLink(index: number, option: ZLinkOption) {
  linkLabels.value = { ...linkLabels.value, [index]: option.label }
}
async function restoreLinkLabel(index: number, target: string, id: string) {
  if (linkLabels.value[index]) return
  const generation = (linkRequestGeneration[index] ?? 0) + 1
  linkRequestGeneration[index] = generation
  try {
    const option = await documentClient.getReference(target, id)
    if (linkRequestGeneration[index] === generation && option) {
      linkLabels.value = { ...linkLabels.value, [index]: option.label }
    }
  } catch {
    // 关联记录已删除或当前用户无权读取时，保留筛选 ID，不阻断其他筛选条件。
  }
}
watch(
  () => props.modelValue.children.map((node, index) =>
    node.type === 'condition' ? { index, field: node.field, value: node.value } : null,
  ),
  conditions => {
    conditions.forEach(condition => {
      if (!condition || typeof condition.value !== 'string' || !condition.value) return
      const field = props.fields.find(item => item.name === condition.field)
      if (field?.type === 'link' && field.target) {
        void restoreLinkLabel(condition.index, field.target, condition.value)
      }
    })
  },
  { immediate: true },
)
</script>

<template>
  <div class="min-w-0" :class="depth ? 'ml-3 rounded-ztx-sm border border-ztx-border bg-ztx-surface p-2' : ''" role="group" :aria-label="depth ? '嵌套筛选条件组' : '筛选条件组'">
    <div v-if="!isRoot" class="mb-2 flex items-center gap-2">
      <span class="text-ztx-caption text-ztx-muted">组内条件</span>
      <ZSelect :model-value="modelValue.logic" :options="[{ value: 'and', label: '且（AND）' }, { value: 'or', label: '或（OR）' }]" aria-label="条件组逻辑" trigger-class="min-w-28" @update:modelValue="updateGroup({ logic: $event as 'and' | 'or' })" />
    </div>
    <div v-for="(node, index) in modelValue.children" :key="index" class="mb-3 min-w-0">
      <template v-if="node.type === 'condition'">
        <template v-if="fieldFor(node)?.type === 'date'">
          <div class="grid min-w-0 grid-cols-[110px_88px_minmax(0,1fr)_28px] items-center gap-1.5">
            <ZSelect :model-value="node.field" :options="fields.filter(item => item.type !== 'table').map(field => ({ value: field.name, label: field.label || field.name }))" aria-label="筛选字段" trigger-class="w-[110px] min-w-[110px]" @update:modelValue="changeField(index, $event)" />
            <ZSelect :model-value="node.operator" :options="operators(fieldFor(node))" aria-label="筛选操作符" trigger-class="w-[88px] min-w-[88px]" @update:modelValue="patchCondition(index, { operator: $event })" />
            <ZButton
              v-if="!['is_set', 'is_not_set'].includes(node.operator)"
              variant="ghost"
              size="sm"
              class="justify-self-start"
              :aria-expanded="customRangeOpen[index] ?? false"
              @click="customRangeOpen = { ...customRangeOpen, [index]: !(customRangeOpen[index] ?? false) }"
            >自定义区间</ZButton>
            <button type="button" class="grid size-7 place-items-center rounded text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" aria-label="删除条件" @click="removeNode(index)"><X :size="14" /></button>
          </div>
          <div v-if="!['is_set', 'is_not_set'].includes(node.operator)" class="mt-1.5 grid min-w-0 grid-cols-[112px_minmax(0,1fr)] items-center gap-1.5">
            <ZSelect
              :options="datePresetOptions"
              placeholder="快捷日期"
              aria-label="日期快捷范围"
              trigger-class="w-full"
              @update:modelValue="applyDatePreset(index, $event as DateRangePreset)"
            />
            <ZDatePicker
              :model-value="String(node.value ?? '')"
              class="min-w-0 w-full"
              aria-label="筛选日期"
              placeholder="YYYY-MM-DD"
              @update:modelValue="updateValue(index, $event)"
            />
          </div>
          <div v-if="fieldFor(node)?.type === 'date' && customRangeOpen[index] && !['is_set', 'is_not_set'].includes(node.operator)" class="mt-1.5 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <ZDateRangePicker
              :model-value="customRanges[index] ?? { start: '', end: '' }"
              class="min-w-0"
              @update:modelValue="updateCustomRange(index, $event)"
              @validation-change="setCustomRangeValidation(index, $event)"
            />
            <ZButton
              size="sm"
              :disabled="customRangeInvalid[index] || !(customRanges[index]?.start && customRanges[index]?.end)"
              @click="applyCustomRange(index)"
            >应用区间</ZButton>
          </div>
        </template>
        <div v-else class="grid min-w-0 grid-cols-[110px_88px_minmax(0,1fr)_28px] items-center gap-1.5">
          <ZSelect :model-value="node.field" :options="fields.filter(item => item.type !== 'table').map(field => ({ value: field.name, label: field.label || field.name }))" aria-label="筛选字段" trigger-class="w-[110px] min-w-[110px]" @update:modelValue="changeField(index, $event)" />
          <ZSelect :model-value="node.operator" :options="operators(fieldFor(node))" aria-label="筛选操作符" trigger-class="w-[88px] min-w-[88px]" @update:modelValue="patchCondition(index, { operator: $event })" />
          <template v-if="!['is_set', 'is_not_set'].includes(node.operator)">
            <ZSelect v-if="fieldFor(node)?.type === 'select' && node.operator !== 'in'" :model-value="String(node.value ?? '')" :options="(fieldFor(node)?.options ?? []).map(option => ({ value: option, label: option }))" placeholder="请选择" aria-label="筛选值" trigger-class="min-w-0 w-full" @update:modelValue="updateValue(index, $event)" />
            <ZLinkSelect
              v-else-if="fieldFor(node)?.type === 'link'"
              :model-value="String(node.value ?? '')"
              :display-value="linkLabels[index] ?? ''"
              :options="linkOptions[index] ?? []"
              :loading="linkLoading[index] ?? false"
              class="min-w-0 w-full"
              aria-label="筛选值"
              placeholder="搜索并选择关联记录"
              @update:modelValue="updateValue(index, $event)"
              @search="searchLink(index, fieldFor(node)?.target ?? '', $event)"
              @select="selectLink(index, $event)"
            />
            <ZInput
              v-else
              :model-value="String(node.value ?? '')"
              :type="valueInputType(fieldFor(node))"
              :step="numberInputStep(fieldFor(node))"
              :show-stepper="fieldFor(node)?.showStepper"
              class="min-w-0 w-full"
              aria-label="筛选值"
              placeholder="输入筛选值"
              @value-change="updateValue(index, $event)"
            />
          </template>
          <div v-else />
          <button type="button" class="grid size-7 place-items-center rounded text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" aria-label="删除条件" @click="removeNode(index)"><X :size="14" /></button>
        </div>
      </template>
      <div v-else class="grid min-w-0 grid-cols-[minmax(0,1fr)_28px] items-start gap-1.5">
        <FilterBuilder :model-value="node" :fields="fields" :depth="depth + 1" class="w-full min-w-0" @update:modelValue="updateNode(index, $event)" />
        <button type="button" class="mt-1 grid size-7 place-items-center rounded text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" aria-label="删除条件" @click="removeNode(index)"><X :size="14" /></button>
      </div>
    </div>
    <div data-testid="filter-group-actions" class="flex flex-wrap items-center gap-2">
      <ZButton variant="ghost" size="sm" @click="addCondition">+ 添加条件</ZButton>
      <template v-if="isRoot">
        <button type="button" class="px-2 py-1 text-ztx-caption text-ztx-muted hover:text-ztx-primary" :aria-expanded="advancedOpen" @click="advancedOpen = !advancedOpen">{{ advancedOpen ? '收起高级条件' : '高级条件' }}</button>
        <ZButton v-if="advancedOpen" data-testid="add-root-filter-group" variant="secondary" size="sm" @click="addGroup">+ 添加条件组</ZButton>
      </template>
      <ZButton v-else-if="depth < 4" variant="secondary" size="sm" @click="addGroup">+ 添加条件组</ZButton>
    </div>
  </div>
</template>
