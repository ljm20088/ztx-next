<script setup lang="ts">
import { computed, h, onActivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkspaceStore } from '../../../shell/workspace/workspace'
import { ZButton, ZDataGrid, ZIconButton, ZInput, ZSelect } from '@ztx/ui'
import { Download, Filter, MoreHorizontal, Plus, RefreshCw, Search, X } from 'lucide-vue-next'
import { formatApiError } from '../../../shared/api'
import { documentClient, type DocumentRecord } from '../document-client'
import { normalizeMetadata, type RuntimeDefinition, type RuntimeField } from '../metadata'
import FilterBuilder from './FilterBuilder.vue'
import { isFilterComplete, type FilterGroup } from '../filter-query'

const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const definition = ref<RuntimeDefinition | null>(null)
const rows = ref<DocumentRecord[]>([])
const page = ref(1)
const pageSize = 20
const total = ref(0)
const search = ref('')
const searchField = ref('')
const filters = ref<FilterGroup>({ type: 'group', logic: 'and', children: [] })
const sortField = ref('')
const sortDirection = ref<'asc' | 'desc'>('desc')
type SortingState = Array<{ id: string; desc: boolean }>
const sorting = computed<SortingState>(() => sortField.value ? [{ id: sortField.value, desc: sortDirection.value === 'desc' }] : [])
const filtersValid = computed(() => filters.value.children.every(isFilterComplete))
const sortDescription = computed(() => {
  if (!sortField.value) return '最后更新时间 ↓'
  const label = visibleFields.value.find(field => field.name === sortField.value)?.label ?? sortField.value
  return label + (sortDirection.value === 'asc' ? ' ↑' : ' ↓')
})
const busy = ref(false)
const error = ref('')
const selectedCount = ref(0)
const selectedRows = ref<DocumentRecord[]>([])
const filtersOpen = ref(false)
const moreOpen = ref(false)
const exportOpen = ref(false)
const filterAnchor = ref<HTMLElement | null>(null)
let searchTimer: ReturnType<typeof setTimeout> | undefined
let loadGeneration = 0
const doctype = computed(() => String(route.params.doctype ?? ''))
const gridStorageKey = computed(() => `ztx:list-layout:${localStorage.getItem('ztx-current-user-id') ?? 'local'}:${doctype.value}`)

const searchFieldOptions = computed(() => [
  { value: '__all__', label: '全部字段' },
  ...(definition.value?.list.search ?? []).map(name => ({
    value: name,
    label: definition.value?.fields.find(field => field.name === name)?.label ?? (name === 'name' ? '单据编号' : name),
  })),
])
const visibleFields = computed(() => {
  const all = definition.value?.fields ?? []
  const names = definition.value?.list.columns ?? []
  return names.map(name => all.find(field => field.name === name)).filter((field): field is RuntimeField => !!field)
})
function defaultColumnWidth(field: RuntimeField) {
  const widths: Record<string, number> = {
    date: 140,
    select: 128,
    money: 160,
    quantity: 132,
    decimal: 132,
    link: 220,
    table: 200,
    input: 180,
  }
  return widths[field.type] ?? 180
}

const columns = computed(() => visibleFields.value.map(field => {
  const option = definition.value?.list.columnOptions[field.name]
  const isPrimary = definition.value?.list.primaryField === field.name
  const canNavigate = isPrimary || (field.type === 'link' && !!field.target)
  return {
    id: field.name,
    accessorFn: (row: DocumentRecord) => row[field.name + '_display'] ?? row[field.name] ?? '',
    header: field.label || field.name,
    size: option?.width ?? defaultColumnWidth(field),
    minSize: option?.minWidth ?? (field.type === 'link' ? 160 : 100),
    maxSize: option?.maxWidth ?? 520,
    enableSorting: definition.value?.list.sort.includes(field.name) ?? false,
    cell: canNavigate ? ({ row }: { row: { original: DocumentRecord } }) => {
      const record = row.original
      const targetDoctype = isPrimary ? doctype.value : field.target
      const targetId = isPrimary ? record.id : record[field.name]
      const value = String(record[field.name + '_display'] ?? record[field.name] ?? '')
      return targetDoctype && typeof targetId === 'string' && targetId
        ? h('button', {
            type: 'button',
            class: 'text-ztx-primary-strong hover:underline',
            onClick: () => openDocument(targetDoctype, targetId),
          }, value)
        : value
    } : undefined,
  }
}))

async function load() {
  const generation = ++loadGeneration
  const requestedDoctype = doctype.value
  const requestedPage = page.value
  if (!requestedDoctype) return
  const isCurrentRequest = () => generation === loadGeneration && doctype.value === requestedDoctype
  busy.value = true
  error.value = ''
  try {
    if (!definition.value || definition.value.doctype !== requestedDoctype) {
      const meta = await documentClient.getMetadata(requestedDoctype)
      if (!isCurrentRequest()) return
      definition.value = normalizeMetadata(meta.metadata)
      searchField.value = definition.value.list.defaultSearchField ?? definition.value.list.search[0] ?? '__all__'
      workspace.updateTabTitle(route.path, definition.value.label || requestedDoctype)
      if (sortField.value && !definition.value.list.sort.includes(sortField.value)) sortField.value = ''

    }
    const result = await documentClient.list(requestedDoctype, {
      page: requestedPage,
      pageSize,
      search: search.value.trim() || undefined,
      searchFields: searchField.value === '__all__'
        ? definition.value.list.search
        : searchField.value ? [searchField.value] : undefined,
      filters: filters.value.children.length ? filters.value : undefined,
      sortField: sortField.value || undefined,
      sortDirection: sortDirection.value,
    })
    if (!isCurrentRequest()) return
    const lastPage = Math.max(1, Math.ceil(result.total / pageSize))
    if (requestedPage > lastPage) {
      page.value = lastPage
      await load()
      return
    }
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (isCurrentRequest()) error.value = formatApiError(cause)
  } finally {
    if (isCurrentRequest()) busy.value = false
  }
}

function searchNow() {
  if (searchTimer) clearTimeout(searchTimer)
  page.value = 1
  void load()
}
function clearSearch() {
  if (!search.value) return
  search.value = ''
  searchNow()
}
function onDocumentPointerDown(event: PointerEvent) {
  if (filtersOpen.value && !filterAnchor.value?.contains(event.target as Node)) filtersOpen.value = false
  if (moreOpen.value && !(event.target as Element).closest('[data-list-more]')) moreOpen.value = false
  if (exportOpen.value && !(event.target as Element).closest('[data-list-export]')) exportOpen.value = false
}
function onDocumentKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    filtersOpen.value = false
    moreOpen.value = false
    exportOpen.value = false
  }
}
function previousPage() {
  if (page.value > 1) {
    page.value--
    void load()
  }
}
function nextPage() {
  if (page.value * pageSize < total.value) {
    page.value++
    void load()
  }
}
function openDocument(targetDoctype: string, id: string) {
  void router.push('/developer/documents/' + encodeURIComponent(targetDoctype) + '/' + encodeURIComponent(id))
}

function exportRows(source: DocumentRecord[], scope: 'selected' | 'page') {
  if (!source.length) return
  const fields = visibleFields.value
  const escapeCell = (value: unknown) => {
    let cell = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    if (/^[=+@\-\t\r]/.test(cell)) cell = "'" + cell
    return '"' + cell.replace(/"/g, '""') + '"'
  }
  const lines = [
    fields.map(field => escapeCell(field.label || field.name)).join(','),
    ...source.map(row => fields.map(field => escapeCell(row[field.name + '_display'] ?? row[field.name])).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = doctype.value + '-' + scope + '.csv'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
function clearFilters() {
  filters.value = { type: 'group', logic: 'and', children: [] }
  filtersOpen.value = false
  searchNow()
}
function clearQuery() {
  search.value = ''
  searchField.value = definition.value?.list.defaultSearchField ?? definition.value?.list.search[0] ?? '__all__'
  filters.value = { type: 'group', logic: 'and', children: [] }
  sortField.value = ''
  sortDirection.value = 'desc'
  filtersOpen.value = false
  moreOpen.value = false
  exportOpen.value = false
  searchNow()
}
function applyFilters() {
  if (!filtersValid.value) return
  filtersOpen.value = false
  searchNow()
}
function changeSort(next: SortingState) {
  const first = next[0]
  sortField.value = first?.id ?? ''
  sortDirection.value = first?.desc ? 'desc' : 'asc'
  searchNow()
}
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const pageNumbers = computed(() => {
  const start = Math.max(1, Math.min(page.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(5, pageCount.value) }, (_, index) => start + index)
})
function goToPage(target: number) {
  if (target >= 1 && target <= pageCount.value && target !== page.value) {
    page.value = target
    void load()
  }
}
watch(doctype, () => {
  definition.value = null
  searchField.value = ''
  rows.value = []
  page.value = 1
  void load()
})
// Given 列表 Tab 从表单重新激活，When 页面恢复，Then 保留查询条件并重新向服务端读取当前页。
onActivated(() => { void load() })
watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(searchNow, 300)
})
onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeyDown)
})
onUnmounted(() => {
  if (searchTimer) clearTimeout(searchTimer)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeyDown)
})
</script>

<template>
  <section class="flex h-full min-h-0 w-full max-w-none flex-1 flex-col gap-3 text-ztx-text">
    <header class="flex min-w-0 flex-nowrap items-center gap-2">
      <label class="relative flex min-w-0 max-w-96 flex-1 items-center gap-1.5">
        <ZSelect
          :model-value="searchField"
          :options="searchFieldOptions"
          aria-label="搜索字段范围"
          class="shrink-0"
          @update:model-value="searchField = $event; searchNow()"
        />
        <span class="relative flex min-w-0 flex-1 items-center">
          <Search :size="16" class="pointer-events-none absolute left-2.5 text-ztx-muted" aria-hidden="true" />
          <ZInput v-model="search" class="pl-8 pr-8" placeholder="输入关键词搜索" aria-label="搜索关键词" @keydown.enter.prevent="searchNow" />
          <button v-if="search" type="button" class="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded text-ztx-muted hover:bg-ztx-surface-raised hover:text-ztx-text" aria-label="清空搜索" @click="clearSearch">
            <X :size="14" />
          </button>
        </span>
      </label>
      <div class="ml-auto flex shrink-0 items-center justify-end gap-1">
        <div ref="filterAnchor" class="relative">
          <ZIconButton label="筛选" :disabled="busy" has-popup="dialog" :expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
            <Filter :size="16" />
          </ZIconButton>
          <div v-if="filtersOpen && definition" class="absolute left-0 top-full z-30 mt-2 flex w-[min(42rem,calc(100vw-2rem))] flex-col gap-3 rounded-ztx-md border border-ztx-border bg-ztx-surface p-3 shadow-xl" role="dialog" aria-label="筛选条件">
            <FilterBuilder v-model="filters" :fields="visibleFields.filter(field => definition?.list.filters.includes(field.name))" />
            <div class="flex items-center justify-between gap-2 border-t border-ztx-border pt-3">
              <p v-if="!filtersValid" class="text-ztx-caption text-ztx-muted" role="status">请补全每条筛选条件的字段和筛选值。</p>
              <div class="ml-auto flex justify-end gap-2">
                <ZButton variant="secondary" size="sm" @click="clearFilters">清除筛选</ZButton>
                <ZButton size="sm" :disabled="busy || !filtersValid" @click="applyFilters">应用筛选</ZButton>
              </div>
            </div>
          </div>
        </div>
        <ZIconButton label="刷新" :disabled="busy" @click="load">
          <RefreshCw :size="16" />
        </ZIconButton>
        <div class="relative" data-list-export>
          <ZIconButton label="导出" :disabled="busy || !rows.length" has-popup="menu" :expanded="exportOpen" @click="exportOpen = !exportOpen">
            <Download :size="16" />
          </ZIconButton>
          <div v-if="exportOpen" class="absolute right-0 top-full z-20 mt-1 min-w-40 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 shadow-lg" role="menu" aria-label="导出选项">
            <ZButton v-if="selectedRows.length" class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="exportOpen = false; exportRows(selectedRows, 'selected')">
              导出已选记录（{{ selectedRows.length }}）
            </ZButton>
            <ZButton class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="exportOpen = false; exportRows(rows, 'page')">
              导出当前页
            </ZButton>
          </div>
        </div>
        <div class="relative" data-list-more>
          <ZIconButton label="更多" :disabled="busy" has-popup="menu" :expanded="moreOpen" @click="moreOpen = !moreOpen">
            <MoreHorizontal :size="17" />
          </ZIconButton>
          <div v-if="moreOpen" class="absolute right-0 top-full z-20 mt-1 min-w-40 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 shadow-lg" role="menu" aria-label="列表更多操作">
            <ZButton class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="moreOpen = false; clearQuery()">
              清除查询条件
            </ZButton>
          </div>
        </div>
        <ZButton size="sm" @click="router.push('/developer/documents/' + encodeURIComponent(doctype))">
          <Plus :size="16" /> 新建
        </ZButton>
      </div>
    </header>

    <p v-if="error" class="rounded-ztx-sm border border-ztx-danger/30 bg-ztx-danger/5 px-3 py-2 text-ztx-caption text-ztx-danger" role="alert">{{ error }}</p>

    <ZDataGrid class="min-h-0 flex-1" :data="rows" :columns="columns" :page-size="100" :searchable="false" :show-pagination="false" :show-summary="false"
      :storage-key="gridStorageKey" :pinned-columns="definition?.list.pinnedColumns ?? []" :sorting="sorting" :manual-sorting="true"
      @sort-change="changeSort" @selection-change="selectedCount = $event" @selection-rows="selectedRows = $event" />

    <footer class="flex flex-wrap items-center justify-between gap-3 text-ztx-caption text-ztx-muted">
      <span aria-live="polite">共 {{ total }} 条 · 已选 {{ selectedCount }} 条 · 排序：{{ sortDescription }}</span>
      <nav class="ml-auto flex items-center gap-1" aria-label="列表分页">
        <ZButton variant="secondary" size="sm" :disabled="busy || page <= 1" @click="previousPage">上一页</ZButton>
        <button v-for="number in pageNumbers" :key="number" type="button" class="min-w-8 rounded-ztx-sm px-2 py-1.5 tabular-nums" :class="number === page ? 'bg-ztx-primary text-white' : 'hover:bg-ztx-surface-raised'" :aria-current="number === page ? 'page' : undefined" @click="goToPage(number)">{{ number }}</button>
        <ZButton variant="secondary" size="sm" :disabled="busy || page >= pageCount" @click="nextPage">下一页</ZButton>
        <span class="ml-2 tabular-nums">共 {{ pageCount }} 页</span>
      </nav>
    </footer>
  </section>
</template>
