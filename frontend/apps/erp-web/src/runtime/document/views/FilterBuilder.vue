<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ZButton, ZInput, ZLinkSelect, type ZLinkOption } from '@ztx/ui'
import type { RuntimeField } from '../metadata'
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
function valueInputType(field?: RuntimeField) {
  if (field?.type === 'date') return 'date'
  if (['money', 'quantity', 'decimal'].includes(field?.type ?? '')) return 'number'
  return 'text'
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
      <select :value="modelValue.logic" class="h-ztx-control rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2 text-ztx-caption focus:border-ztx-primary focus:outline-none focus:ring-2 focus:ring-ztx-primary/15" aria-label="条件组逻辑" @change="updateGroup({ logic: ($event.target as HTMLSelectElement).value as 'and' | 'or' })">
        <option value="and">且（AND）</option><option value="or">或（OR）</option>
      </select>
    </div>
    <div v-for="(node, index) in modelValue.children" :key="index" class="mb-2 flex min-w-0 flex-wrap items-start gap-2">
      <template v-if="node.type === 'condition'">
        <select :value="node.field" class="h-ztx-control min-w-28 flex-1 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2 text-ztx-caption focus:border-ztx-primary focus:outline-none focus:ring-2 focus:ring-ztx-primary/15" aria-label="筛选字段" @change="changeField(index, ($event.target as HTMLSelectElement).value)">
          <option v-for="field in fields.filter(item => item.type !== 'table')" :key="field.name" :value="field.name">{{ field.label || field.name }}</option>
        </select>
        <select :value="node.operator" class="h-ztx-control min-w-28 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2 text-ztx-caption focus:border-ztx-primary focus:outline-none focus:ring-2 focus:ring-ztx-primary/15" aria-label="筛选操作符" @change="patchCondition(index, { operator: ($event.target as HTMLSelectElement).value })">
          <option v-for="option in operators(fieldFor(node))" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <template v-if="!['is_set', 'is_not_set'].includes(node.operator)">
          <select v-if="fieldFor(node)?.type === 'select' && node.operator !== 'in'" :value="String(node.value ?? '')" class="h-ztx-control min-w-28 flex-1 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2 text-ztx-caption focus:border-ztx-primary focus:outline-none focus:ring-2 focus:ring-ztx-primary/15" aria-label="筛选值" @change="updateValue(index, ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option><option v-for="option in fieldFor(node)?.options ?? []" :key="option" :value="option">{{ option }}</option>
          </select>
          <ZLinkSelect
            v-else-if="fieldFor(node)?.type === 'link'"
            :model-value="String(node.value ?? '')"
            :display-value="linkLabels[index] ?? ''"
            :options="linkOptions[index] ?? []"
            :loading="linkLoading[index] ?? false"
            class="min-w-32 flex-[2]"
            aria-label="筛选值"
            placeholder="搜索并选择关联记录"
            @update:model-value="updateValue(index, $event)"
            @search="searchLink(index, fieldFor(node)?.target ?? '', $event)"
            @select="selectLink(index, $event)"
          />
          <ZInput v-else :model-value="String(node.value ?? '')" :type="valueInputType(fieldFor(node))" :step="valueInputType(fieldFor(node)) === 'number' ? 'any' : undefined" class="min-w-32 flex-[2]" aria-label="筛选值" placeholder="输入筛选值" @update:model-value="updateValue(index, $event)" />
        </template>
      </template>
      <FilterBuilder v-else :model-value="node" :fields="fields" :depth="depth + 1" class="w-full" @update:model-value="updateNode(index, $event)" />
      <ZButton variant="ghost" size="sm" aria-label="删除条件" @click="removeNode(index)">删除</ZButton>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <ZButton variant="secondary" size="sm" @click="addCondition">+ 添加条件</ZButton>
      <template v-if="isRoot">
        <button type="button" class="px-2 py-1 text-ztx-caption text-ztx-muted hover:text-ztx-primary" :aria-expanded="advancedOpen" @click="advancedOpen = !advancedOpen">{{ advancedOpen ? '收起高级条件' : '高级条件' }}</button>
        <ZButton v-if="advancedOpen" variant="secondary" size="sm" @click="addGroup">+ 添加条件组</ZButton>
      </template>
      <ZButton v-else-if="depth < 4" variant="secondary" size="sm" @click="addGroup">+ 添加条件组</ZButton>
    </div>
  </div>
</template>
