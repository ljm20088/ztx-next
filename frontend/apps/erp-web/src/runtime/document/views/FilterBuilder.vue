<script setup lang="ts">
import { computed } from 'vue'
import type { RuntimeField } from '../metadata'
import type { FilterCondition, FilterGroup, FilterNode } from '../filter-query'

defineOptions({ name: 'FilterBuilder' })
const props = withDefaults(defineProps<{
  modelValue: FilterGroup
  fields: RuntimeField[]
  depth?: number
}>(), { depth: 0 })
const emit = defineEmits<{ 'update:modelValue': [value: FilterGroup] }>()
const isRoot = computed(() => props.depth === 0)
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
  const field = props.fields.find(item => item.type !== 'table')?.name ?? ''
  updateGroup({ children: [...props.modelValue.children, { type: 'condition', field, operator: 'contains', value: '' }] })
}
function addGroup() {
  updateGroup({ children: [...props.modelValue.children, { type: 'group', logic: 'and', children: [] }] })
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
  patchCondition(index, { field: fieldName, operator, value: '' })
}
function valueInputType(field?: RuntimeField) {
  if (field?.type === 'date') return 'date'
  if (['money', 'quantity', 'decimal'].includes(field?.type ?? '')) return 'number'
  return 'text'
}
function updateValue(index: number, value: string) {
  patchCondition(index, { value })
}
</script>

<template>
  <div class="min-w-0 rounded-ztx-sm border border-ztx-border bg-ztx-surface p-2" :class="depth ? 'ml-3' : ''" role="group" :aria-label="depth ? '嵌套筛选条件组' : '筛选条件组'">
    <div class="mb-2 flex flex-wrap items-center gap-2">
      <span class="text-ztx-caption text-ztx-muted">{{ isRoot ? '条件组之间' : '组内条件' }}</span>
      <select v-if="!isRoot" :value="modelValue.logic" class="rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2 py-1 text-ztx-caption" aria-label="条件组逻辑" @change="updateGroup({ logic: ($event.target as HTMLSelectElement).value as 'and' | 'or' })">
        <option value="and">且（AND）</option><option value="or">或（OR）</option>
      </select>
      <span v-else class="rounded-ztx-sm bg-ztx-surface-raised px-2 py-1 text-ztx-caption">或（OR）</span>
      <span class="text-ztx-caption text-ztx-muted">{{ isRoot ? '不同组之间默认 OR' : '' }}</span>
    </div>
    <div v-for="(node, index) in modelValue.children" :key="index" class="mb-2 flex min-w-0 flex-wrap items-start gap-2">
      <template v-if="node.type === 'condition'">
        <select :value="node.field" class="min-w-28 flex-1 rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2 py-1.5 text-ztx-caption" aria-label="筛选字段" @change="changeField(index, ($event.target as HTMLSelectElement).value)">
          <option v-for="field in fields.filter(item => item.type !== 'table')" :key="field.name" :value="field.name">{{ field.label || field.name }}</option>
        </select>
        <select :value="node.operator" class="min-w-28 rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2 py-1.5 text-ztx-caption" aria-label="筛选操作符" @change="patchCondition(index, { operator: ($event.target as HTMLSelectElement).value })">
          <option v-for="option in operators(fieldFor(node))" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <template v-if="!['is_set', 'is_not_set'].includes(node.operator)">
          <select v-if="fieldFor(node)?.type === 'select' && node.operator !== 'in'" :value="String(node.value ?? '')" class="min-w-28 flex-1 rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2 py-1.5 text-ztx-caption" aria-label="筛选值" @change="updateValue(index, ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option><option v-for="option in fieldFor(node)?.options ?? []" :key="option" :value="option">{{ option }}</option>
          </select>
          <input v-else :type="valueInputType(fieldFor(node))" :value="String(node.value ?? '')" :step="valueInputType(fieldFor(node)) === 'number' ? 'any' : undefined" class="min-w-32 flex-[2] rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2 py-1.5 text-ztx-caption" aria-label="筛选值" placeholder="输入筛选值" @input="updateValue(index, ($event.target as HTMLInputElement).value)">
        </template>
      </template>
      <FilterBuilder v-else :model-value="node" :fields="fields" :depth="depth + 1" class="w-full" @update:model-value="updateNode(index, $event)" />
      <button type="button" class="rounded-ztx-sm px-2 py-1.5 text-ztx-caption text-ztx-muted hover:bg-ztx-surface-raised" aria-label="删除条件" @click="removeNode(index)">删除</button>
    </div>
    <div class="flex flex-wrap gap-2">
      <button v-if="!isRoot" type="button" class="rounded-ztx-sm border border-ztx-border px-2 py-1 text-ztx-caption hover:bg-ztx-surface-raised" @click="addCondition">+ 添加条件</button>
      <button v-if="depth < 4" type="button" class="rounded-ztx-sm border border-ztx-border px-2 py-1 text-ztx-caption hover:bg-ztx-surface-raised" @click="addGroup">+ 添加条件组</button>
    </div>
  </div>
</template>
