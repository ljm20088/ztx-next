<script setup lang="ts">
import { ref, watch } from 'vue'
import { ZAlert, ZButton, ZDatePicker, ZDialog, ZFormField, ZInput, ZInputNumber, ZPagination, ZSelect, ZLinkSelect } from '@ztx/ui'
import { formatApiError } from '../../../shared/api'
import { normalizeMetadata, type RuntimeDefinition, type RuntimeField } from '../metadata'
import type { DocumentDataSource, DocumentRecord } from '../document-client'
import { buildLinkAdvancedSearchFilters } from '../link-advanced-search'
import { getFieldOptionOptions, loadFieldOptionDictionaries } from '../option-dictionaries'
import type { ZLinkOption } from '@ztx/ui'

const props = defineProps<{
  open: boolean
  target: string
  field: RuntimeField | null
  record: Record<string, unknown>
  dataSource: DocumentDataSource
  dictionaryScopeKey: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  select: [option: ZLinkOption]
}>()

const definition = ref<RuntimeDefinition | null>(null)
const rows = ref<DocumentRecord[]>([])
const loading = ref(false)
const error = ref('')
const search = ref('')
const filterValues = ref<Record<string, string>>({})
const linkOptions = ref<Record<string, ZLinkOption[]>>({})
const linkLabels = ref<Record<string, string>>({})
const linkLoading = ref<Record<string, boolean>>({})
const linkGenerations: Record<string, number> = {}
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
let generation = 0

async function loadRows(requestGeneration = generation) {
  if (!props.open || !props.field || !definition.value) return
  loading.value = true
  error.value = ''
  try {
    const linkFilters = buildLinkAdvancedSearchFilters(props.field, props.record)
    const configuredFilters = definition.value.list.filters.flatMap(name => {
      const value = filterValues.value[name]?.trim()
      const filterField = definition.value?.fields.find(field => field.name === name)
      if (!value || !filterField || filterField.type === 'table') return []
      return [{ type: 'condition' as const, field: name, operator: filterField.type === 'input' ? 'contains' : 'eq', value }]
    })
    const filters = linkFilters || configuredFilters.length
      ? { type: 'group' as const, logic: 'and' as const, children: [...(linkFilters?.children ?? []), ...configuredFilters] }
      : undefined
    const sort = definition.value.list.sort[0] ?? ''
    const result = await props.dataSource.dictionaries.list(props.target, {
      page: page.value,
      pageSize: pageSize.value,
      search: search.value.trim() || undefined,
      searchFields: definition.value.list.search,
      sortField: sort.split(':')[0] || undefined,
      sortDirection: 'desc',
      filters,
    })
    if (requestGeneration !== generation || !props.open) return
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (requestGeneration !== generation || !props.open) return
    rows.value = []
    total.value = 0
    error.value = formatApiError(cause)
  } finally {
    if (requestGeneration === generation) loading.value = false
  }
}

async function openSearch() {
  const requestGeneration = ++generation
  definition.value = null
  rows.value = []
  total.value = 0
  search.value = ''
  filterValues.value = {}
  page.value = 1
  error.value = ''
  try {
    const metadata = await props.dataSource.getMetadata(props.target)
    if (requestGeneration !== generation || !props.open) return
    definition.value = normalizeMetadata(metadata.metadata)
    await loadFieldOptionDictionaries(definition.value.fields, props.dataSource.dictionaries)
    if (requestGeneration !== generation || !props.open) return
    await loadRows(requestGeneration)
  } catch (cause) {
    if (requestGeneration === generation && props.open) error.value = formatApiError(cause)
  }
}

watch(() => [props.open, props.target] as const, ([open]) => {
  if (open) void openSearch()
  else {
    generation++
    loading.value = false
  }
}, { immediate: true })

function choose(row: DocumentRecord) {
  if (!row.id || !definition.value) return
  const labelField = definition.value.displayField
    ? definition.value.fields.find(field => field.name === definition.value?.displayField)
    : definition.value.fields.find(field => ['name', 'title', 'label'].includes(field.name)) ??
      (definition.value.identifierField
        ? definition.value.fields.find(field => field.name === definition.value?.identifierField)
        : undefined)
  const label = String((labelField ? row[labelField.name] : undefined) ?? row.label ?? row.name ?? row.title ?? row.id)
  const identifier = definition.value.identifierField
    ? String(row[definition.value.identifierField] ?? '')
    : ''
  emit('select', { id: row.id, label, description: identifier || undefined })
  emit('update:open', false)
}

async function searchLinkFilter(name: string, target: string | undefined, query: string) {
  if (!target) return
  const dialogGeneration = generation
  const requestGeneration = (linkGenerations[name] ?? 0) + 1
  linkGenerations[name] = requestGeneration
  linkLoading.value = { ...linkLoading.value, [name]: true }
  try {
    const result = await props.dataSource.searchReferences(target, query)
    if (linkGenerations[name] === requestGeneration && dialogGeneration === generation && props.open) {
      linkOptions.value = { ...linkOptions.value, [name]: result.items }
    }
  } catch {
    if (linkGenerations[name] === requestGeneration && dialogGeneration === generation) {
      linkOptions.value = { ...linkOptions.value, [name]: [] }
    }
  } finally {
    if (linkGenerations[name] === requestGeneration) {
      linkLoading.value = { ...linkLoading.value, [name]: false }
    }
  }
}

function setLinkFilter(name: string, value: string) {
  filterValues.value = { ...filterValues.value, [name]: value }
  if (!value) {
    const labels = { ...linkLabels.value }
    delete labels[name]
    linkLabels.value = labels
    searchRows()
  }
}

function selectLinkFilter(name: string, option: ZLinkOption) {
  filterValues.value = { ...filterValues.value, [name]: option.id }
  linkLabels.value = { ...linkLabels.value, [name]: option.label }
  searchRows()
}

function searchRows() {
  page.value = 1
  void loadRows()
}
</script>

<template>
  <ZDialog :open="open" title="高级搜索" :description="definition?.label || target || '选择关联档案'" size="lg" @update:open="emit('update:open', $event)">
    <div class="flex min-h-0 flex-col gap-3">
      <div class="flex items-center gap-2">
        <ZInput v-model="search" aria-label="搜索关联档案" placeholder="输入关键词搜索" class="min-w-0 flex-1" @enter="searchRows" />
        <ZButton variant="secondary" :disabled="loading" @click="searchRows">搜索</ZButton>
      </div>
      <div v-if="definition?.list.filters.length" class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <ZFormField v-for="name in definition.list.filters" :key="name" :label="definition.fields.find(field => field.name === name)?.label || name" :field-id="'advanced-link-filter-' + name">
          <ZSelect
            v-if="definition.fields.find(field => field.name === name)?.type === 'select'"
            :id="'advanced-link-filter-' + name"
            v-model="filterValues[name]"
            :aria-label="definition.fields.find(field => field.name === name)?.label || name"
            :options="[{ value: '', label: '全部' }, ...getFieldOptionOptions(definition.fields.find(field => field.name === name)?.dictionary, definition.fields.find(field => field.name === name)?.options ?? [], { includeDisabled: true }, dictionaryScopeKey)]"
            @update:model-value="searchRows"
          />
          <ZLinkSelect
            v-else-if="definition.fields.find(field => field.name === name)?.type === 'link'"
            :model-value="filterValues[name] ?? ''"
            :display-value="linkLabels[name] ?? ''"
            :options="linkOptions[name] ?? []"
            :loading="linkLoading[name] ?? false"
            :aria-label="definition.fields.find(field => field.name === name)?.label || name"
            placeholder="搜索并选择关联记录"
            @update:model-value="setLinkFilter(name, $event)"
            @search="searchLinkFilter(name, definition.fields.find(field => field.name === name)?.target, $event)"
            @select="selectLinkFilter(name, $event)"
          />
          <ZDatePicker
            v-else-if="definition.fields.find(field => field.name === name)?.type === 'date'"
            :id="'advanced-link-filter-' + name"
            :model-value="filterValues[name] ?? ''"
            :aria-label="definition.fields.find(field => field.name === name)?.label || name"
            placeholder="选择日期"
            @update:model-value="filterValues[name] = $event; searchRows()"
          />
          <ZInputNumber
            v-else-if="['money', 'quantity', 'decimal'].includes(definition.fields.find(field => field.name === name)?.type ?? '')"
            :id="'advanced-link-filter-' + name"
            :model-value="filterValues[name] ?? ''"
            :aria-label="definition.fields.find(field => field.name === name)?.label || name"
            @update:model-value="filterValues[name] = $event; searchRows()"
            @enter="searchRows"
          />
          <ZInput
            v-else
            :id="'advanced-link-filter-' + name"
            v-model="filterValues[name]"
            :aria-label="definition.fields.find(field => field.name === name)?.label || name"
            placeholder="筛选值"
            @enter="searchRows"
          />
        </ZFormField>
      </div>
      <ZAlert v-if="error" tone="warning" role="alert">{{ error }}</ZAlert>
      <div class="min-h-48 overflow-auto rounded-ztx-md border border-ztx-border">
        <table class="w-full border-collapse text-left text-ztx-body">
          <thead class="sticky top-0 bg-ztx-surface-soft text-ztx-caption text-ztx-muted">
            <tr><th v-for="name in definition?.list.columns ?? []" :key="name" class="whitespace-nowrap px-3 py-2">{{ definition?.fields.find(field => field.name === name)?.label || name }}</th></tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td :colspan="Math.max(1, definition?.list.columns.length ?? 1)" class="px-3 py-8 text-center text-ztx-muted">正在加载…</td></tr>
            <tr v-else-if="!error && rows.length === 0"><td :colspan="Math.max(1, definition?.list.columns.length ?? 1)" class="px-3 py-8 text-center text-ztx-muted">没有匹配的记录</td></tr>
            <tr v-for="row in rows" v-else :key="String(row.id)" class="cursor-pointer border-t border-ztx-border hover:bg-ztx-surface-warm" tabindex="0" @click="choose(row)" @keydown.enter="choose(row)">
              <td v-for="name in definition?.list.columns ?? []" :key="name" class="max-w-64 truncate px-3 py-2">{{ String(row[name] ?? '') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ZPagination :page="page" :page-size="pageSize" :total="total" :disabled="loading" @update:page="page = $event; void loadRows()" @update:page-size="pageSize = $event; page = 1; void loadRows()" />
    </div>
    <template #footer><ZButton variant="secondary" @click="emit('update:open', false)">关闭</ZButton></template>
  </ZDialog>
</template>
