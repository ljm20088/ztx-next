<script setup lang="ts">
import { computed, h, onActivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkspaceStore } from '../../../shell/workspace/workspace'
import { ZButton, ZDataGrid, ZIconButton } from '@ztx/ui'
import { ArrowUpDown, Download, Filter, MoreHorizontal, Plus, RefreshCw } from 'lucide-vue-next'
import { formatApiError } from '../../../shared/api'
import { documentClient, type DocumentRecord } from '../document-client'
import { normalizeMetadata, type RuntimeDefinition, type RuntimeField } from '../metadata'

const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const definition = ref<RuntimeDefinition | null>(null)
const rows = ref<DocumentRecord[]>([])
const page = ref(1)
const pageSize = 20
const total = ref(0)
const search = ref('')
const filterField = ref('')
const filterValue = ref('')
const sortField = ref('')
const sortDirection = ref<'asc' | 'desc'>('desc')
const busy = ref(false)
const error = ref('')
const selectedCount = ref(0)
const selectedRows = ref<DocumentRecord[]>([])
const filtersOpen = ref(false)
const sortOpen = ref(false)
const moreOpen = ref(false)
let loadGeneration = 0
const doctype = computed(() => String(route.params.doctype ?? ''))
const gridStorageKey = computed(() => `ztx:list-layout:${localStorage.getItem('ztx-current-user-id') ?? 'local'}:${doctype.value}`)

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
    enableSorting: false,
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
      workspace.updateTabTitle(route.path, definition.value.label || requestedDoctype)
      if (sortField.value && !definition.value.list.sort.includes(sortField.value)) sortField.value = ''
      if (filterField.value && !definition.value.list.filters.includes(filterField.value)) filterField.value = ''
    }
    const result = await documentClient.list(requestedDoctype, {
      page: requestedPage,
      pageSize,
      search: search.value.trim() || undefined,
      filterField: filterField.value || undefined,
      filterValue: filterValue.value.trim() || undefined,
      sortField: sortField.value || undefined,
      sortDirection: sortDirection.value,
    })
    if (!isCurrentRequest()) return
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (isCurrentRequest()) error.value = formatApiError(cause)
  } finally {
    if (isCurrentRequest()) busy.value = false
  }
}

function searchNow() {
  page.value = 1
  void load()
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
  search.value = ''
  filterField.value = ''
  filterValue.value = ''
  sortField.value = ''
  sortDirection.value = 'desc'
  searchNow()
}
watch(doctype, () => {
  definition.value = null
  rows.value = []
  page.value = 1
  void load()
})
// Given 列表 Tab 从表单重新激活，When 页面恢复，Then 保留查询条件并重新向服务端读取当前页。
onActivated(() => { void load() })
</script>

<template>
  <section class="flex h-full min-h-0 w-full max-w-none flex-1 flex-col gap-3 text-ztx-text">
    <header class="flex flex-wrap items-center gap-2">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <label class="min-w-48 max-w-72 flex-1">
          <span class="sr-only">搜索列表</span>
          <input v-model="search" class="h-8 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text"
            placeholder="搜索列表字段" aria-label="搜索列表字段" @keyup.enter="searchNow">
        </label>
        <span v-if="search" class="rounded-ztx-sm bg-ztx-surface-raised px-2 py-1 text-ztx-caption text-ztx-muted">搜索：{{ search }}</span>
        <span v-if="filterField && filterValue" class="rounded-ztx-sm bg-ztx-surface-raised px-2 py-1 text-ztx-caption text-ztx-muted">
          {{ visibleFields.find(field => field.name === filterField)?.label || filterField }}：{{ filterValue }}
        </span>
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-1">
        <ZIconButton label="筛选" :disabled="busy" :expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
          <Filter :size="16" />
        </ZIconButton>
        <ZIconButton label="排序" :disabled="busy" :expanded="sortOpen" @click="sortOpen = !sortOpen">
          <ArrowUpDown :size="16" />
        </ZIconButton>
        <ZButton size="sm" @click="router.push('/developer/documents/' + encodeURIComponent(doctype))">
          <Plus :size="16" /> 新建
        </ZButton>
        <ZIconButton v-if="selectedRows.length" :label="'批量导出 (' + selectedRows.length + ')'" :disabled="busy" @click="exportRows(selectedRows, 'selected')">
          <Download :size="16" />
        </ZIconButton>
        <ZIconButton label="导出当前页" :disabled="busy || !rows.length" @click="exportRows(rows, 'page')">
          <Download :size="16" />
        </ZIconButton>
        <div class="relative">
          <ZIconButton label="更多" :disabled="busy" has-popup="menu" :expanded="moreOpen" @click="moreOpen = !moreOpen">
            <MoreHorizontal :size="17" />
          </ZIconButton>
          <div v-if="moreOpen" class="absolute right-0 top-full z-20 mt-1 min-w-32 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 shadow-lg" role="menu" aria-label="列表更多操作">
            <ZButton class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="moreOpen = false; load()">
              <RefreshCw :size="14" /> 刷新列表
            </ZButton>
            <ZButton class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="moreOpen = false; clearFilters()">
              清除查询条件
            </ZButton>
          </div>
        </div>
      </div>
    </header>

    <p v-if="error" class="rounded-ztx-sm border border-ztx-danger/30 bg-ztx-danger/5 px-3 py-2 text-ztx-caption text-ztx-danger" role="alert">{{ error }}</p>

    <div v-if="filtersOpen" class="flex flex-wrap items-end gap-2 rounded-ztx-md border border-ztx-border bg-ztx-surface p-3">
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        筛选字段
        <select v-model="filterField" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="">不筛选</option>
          <option v-for="name in definition?.list.filters ?? []" :key="name" :value="name">
            {{ visibleFields.find(field => field.name === name)?.label || name }}
          </option>
        </select>
      </label>
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        筛选值
        <input v-model="filterValue" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text" @keyup.enter="searchNow">
      </label>
      <ZButton size="sm" :disabled="busy" @click="searchNow">应用筛选</ZButton>
    </div>

    <div v-if="sortOpen" class="flex flex-wrap items-end gap-2 rounded-ztx-md border border-ztx-border bg-ztx-surface p-3">
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        排序字段
        <select v-model="sortField" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="">默认排序</option>
          <option v-for="name in definition?.list.sort ?? []" :key="name" :value="name">
            {{ visibleFields.find(field => field.name === name)?.label || name }}
          </option>
        </select>
      </label>
      <label class="text-ztx-caption text-ztx-muted">
        顺序
        <select v-model="sortDirection" class="mt-1 rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="asc">升序</option><option value="desc">降序</option>
        </select>
      </label>
      <ZButton size="sm" :disabled="busy" @click="searchNow">应用排序</ZButton>
    </div>

    <ZDataGrid class="min-h-0 flex-1" :data="rows" :columns="columns" :page-size="100" :searchable="false" :show-pagination="false" :show-summary="false"
      :storage-key="gridStorageKey" :pinned-columns="definition?.list.pinnedColumns ?? []"
      @selection-change="selectedCount = $event" @selection-rows="selectedRows = $event" />

    <footer class="flex flex-wrap items-center justify-between gap-3 text-ztx-caption text-ztx-muted">
      <span aria-live="polite">共 {{ total }} 条 · 当前页 {{ rows.length }} 条 · 已选 {{ selectedCount }} 条</span>
      <div class="ml-auto flex items-center gap-2">
        <span class="tabular-nums">第 {{ page }} 页 · 每页 {{ pageSize }} 条 · 搜索、筛选和排序由服务端执行</span>
        <ZButton variant="secondary" size="sm" :disabled="busy || page <= 1" @click="previousPage">上一页</ZButton>
        <ZButton variant="secondary" size="sm" :disabled="busy || page * pageSize >= total" @click="nextPage">下一页</ZButton>
      </div>
    </footer>
  </section>
</template>
