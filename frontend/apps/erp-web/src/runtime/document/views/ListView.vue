<script setup lang="ts">
import { computed, h, onActivated, onDeactivated, onUnmounted, ref, useSlots, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkspaceStore } from '../../../shell/workspace/workspace'
import { formatDateValue, ZAlert, ZButton, ZDataGrid, ZDatePicker, ZPagination, ZDropdownMenu, ZDropdownMenuItem, ZEmptyState, ZIconButton, ZInput, ZLinkSelect, ZPopover, ZSelect, ZStatusTag, ZSkeleton } from '@ztx/ui'
import { ZDownload as Download, ZFilter as Filter, ZMoreHorizontal as MoreHorizontal, ZPlus as Plus, ZRefreshCw as RefreshCw, ZX as X } from '@ztx/ui'
import { formatApiError } from '../../../shared/api'
import { confirmAction, notify } from '../../../shared/overlays'
import type { DocumentRecord, LinkOption, OneTimeCredential } from '../document-client'
import { documentListDataSource, type ListDataSource } from './list-data-source'
import { inferListColumnWidth, listColumnWidthLimits, normalizeDoctypeKey, normalizeMetadata, numberInputStep, type RuntimeDefinition, type RuntimeField, type RuntimeListAction } from '../metadata'
import FilterBuilder from './FilterBuilder.vue'
import { combineFilters, isFilterComplete, type FilterGroup } from '../filter-query'
import { getOptionLabel, getFieldOptionOptions, loadFieldOptionDictionaries } from '../option-dictionaries'
import { createXlsxWorkbook } from './xlsx-export'
import { cloneListValue, createListStateSnapshot, normalizeListPageSize, normalizeListState, type WorkspaceListState } from './list-state'
import { createListRequestLifecycle } from './list-request-lifecycle'
import { getCorrectedListPage } from './list-pagination'
import { createListMetadataLoader } from './list-metadata-lifecycle'
import { createListQuickLinkSearchLifecycle } from './list-quick-link-search-lifecycle'

const props = withDefaults(defineProps<{
  doctype?: string
  dataSource?: ListDataSource
  documentRouteBase?: string
  showCreate?: boolean
}>(), {
  showCreate: true,
})
const emit = defineEmits<{
  'load-error': [message: string]
  'load-success': []
}>()
const slots = useSlots()
const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const doctype = computed(() => props.doctype || String(route.params.doctype ?? ''))
const listDataSource = computed(() => props.dataSource ?? documentListDataSource)
const dictionarySource = computed(() => listDataSource.value.dictionaries)
const dictionaryScopeKey = computed(() => dictionarySource.value.scopeKey)
const listSelectionKey = computed(() => `${normalizeDoctypeKey(doctype.value)}:${dictionaryScopeKey.value}`)
const documentRouteBase = computed(() => props.documentRouteBase ?? '')
function readSavedListState(key: string): WorkspaceListState | undefined {
  const inMemory = normalizeListState(workspace.getListState(key))
  if (inMemory) return inMemory
  try {
    const stored = sessionStorage.getItem('ztx:list-state:' + key)
    return stored ? normalizeListState(JSON.parse(stored)) : undefined
  } catch {
    return undefined
  }
}
const initialListState = readSavedListState(doctype.value)
const definition = ref<RuntimeDefinition | null>(null)
const rows = ref<DocumentRecord[]>([])
const page = ref(initialListState?.page ?? 1)
const pageSize = ref((initialListState?.pageSize ?? 20))
const total = ref(0)
const quickFilterValues = ref<Record<string, string>>({ ...(initialListState?.quickFilterValues ?? {}) })
const quickLinkOptions = ref<Record<string, LinkOption[]>>({})
const quickLinkSearchLifecycle = createListQuickLinkSearchLifecycle()
const quickLinkLabels = ref<Record<string, string>>({ ...(initialListState?.quickLinkLabels ?? {}) })
const filters = ref<FilterGroup>(initialListState?.filters
  ? cloneListValue(initialListState.filters) as FilterGroup
  : { type: 'group', logic: 'and', children: [] })
const appliedFilters = ref<FilterGroup>(initialListState?.appliedFilters
  ? cloneListValue(initialListState.appliedFilters) as FilterGroup
  : { type: 'group', logic: 'and', children: [] })
const sortField = ref(initialListState?.sortField ?? '')
const sortDirection = ref<'asc' | 'desc'>(initialListState?.sortDirection ?? 'desc')
type SortingState = Array<{ id: string; desc: boolean }>
const sorting = computed<SortingState>(() => sortField.value ? [{ id: sortField.value, desc: sortDirection.value === 'desc' }] : [])
const filtersValid = computed(() => filters.value.children.every(isFilterComplete))
function countFilterConditions(group: FilterGroup): number {
  return group.children.reduce((count, node) =>
    count + (node.type === 'condition' ? 1 : countFilterConditions(node)), 0)
}
const activeFilterCount = computed(() => quickFilterConditions.value.length + countFilterConditions(appliedFilters.value))
const quickFilterConditions = computed(() => (definition.value?.list.quickFilters ?? []).flatMap(fieldName => {
  const value = quickFilterValues.value[fieldName]?.trim()
  if (!value) return []
  const field = definition.value?.fields.find(candidate => candidate.name === fieldName)
  if (!field) return []
  return [{ type: 'condition' as const, field: fieldName, operator: field.type === 'input' ? 'contains' : 'eq', value }]
}))
const combinedFilters = computed<FilterGroup>(() =>
  combineFilters(quickFilterConditions.value, appliedFilters.value),
)
const busy = ref(false)
const actionBusyKey = ref('')
const actionCredential = ref<OneTimeCredential | null>(null)
const error = ref('')
const selectedRows = ref<DocumentRecord[]>(workspace.getListSelection(listSelectionKey.value))
watch(selectedRows, rows => {
  workspace.setListSelection(listSelectionKey.value, rows)
}, { flush: 'sync' })
watch(listSelectionKey, (key, previousKey) => {
  workspace.setListSelection(previousKey, selectedRows.value)
  selectedRows.value = workspace.getListSelection(key)
}, { flush: 'sync' })
const filtersOpen = ref(false)
const moreOpen = ref(false)
const exportOpen = ref(false)
const exportingAll = ref(false)
watch(filtersOpen, open => {
  // Given 用户打开筛选面板，When 开始编辑，Then 从已应用条件复制草稿，取消关闭不会污染当前查询。
  if (!open) return
  filters.value = JSON.parse(JSON.stringify(appliedFilters.value)) as FilterGroup
  // Given 当前没有已应用条件，When 打开普通筛选，Then 默认展示一行字段、操作符和值，不要求用户先点击添加。
  if (!filters.value.children.length) {
    const firstFilterField = definition.value?.list.filters
      .map(name => definition.value?.fields.find(field => field.name === name))
      .find((field): field is RuntimeField => !!field && field.type !== 'table')
    if (firstFilterField) {
      filters.value = {
        ...filters.value,
        children: [{
          type: 'condition',
          field: firstFilterField.name,
          operator: firstFilterField.type === 'input' ? 'contains' : 'eq',
          value: '',
        }],
      }
    }
  }
})
let searchTimer: ReturnType<typeof setTimeout> | undefined
const listRequestLifecycle = createListRequestLifecycle()
const listMetadataLoader = createListMetadataLoader()

watch(
  [listDataSource, dictionaryScopeKey],
  ([source, scopeKey], [previousSource, previousScopeKey]) => {
    if (source === previousSource && scopeKey === previousScopeKey) return
    listRequestLifecycle.invalidate()
    invalidateQuickLinkSearches()
    if (source !== previousSource) selectedRows.value = []
    actionBusyKey.value = ''
    actionCredential.value = null
    definition.value = null
    rows.value = []
    total.value = 0
    quickFilterValues.value = {}
    quickLinkOptions.value = {}
    quickLinkLabels.value = {}
    filters.value = { type: 'group', logic: 'and', children: [] }
    appliedFilters.value = { type: 'group', logic: 'and', children: [] }
    sortField.value = ''
    sortDirection.value = 'desc'
    page.value = 1
    filtersOpen.value = false
    moreOpen.value = false
    exportOpen.value = false
    error.value = ''
    void load()
  },
  { flush: 'sync' },
)

function persistListState() {
  if (!doctype.value) return
  const state = createListStateSnapshot({
    quickFilterValues: quickFilterValues.value,
    quickLinkLabels: quickLinkLabels.value,
    filters: filters.value,
    appliedFilters: appliedFilters.value,
    sortField: sortField.value,
    sortDirection: sortDirection.value,
    page: page.value,
    pageSize: pageSize.value,
  })
  workspace.setListState(doctype.value, state)
  try {
    sessionStorage.setItem('ztx:list-state:' + doctype.value, JSON.stringify(state))
  } catch {
    // 浏览器存储不可用时仍保留工作区内存状态。
  }
}

function restoreListState() {
  const savedState = readSavedListState(doctype.value)
  if (!savedState) return
  quickFilterValues.value = { ...savedState.quickFilterValues }
  quickLinkLabels.value = { ...savedState.quickLinkLabels }
  filters.value = savedState.filters
    ? cloneListValue(savedState.filters) as FilterGroup
    : { type: 'group', logic: 'and', children: [] }
  appliedFilters.value = savedState.appliedFilters
    ? cloneListValue(savedState.appliedFilters) as FilterGroup
    : { type: 'group', logic: 'and', children: [] }
  sortField.value = savedState.sortField
  sortDirection.value = savedState.sortDirection
  page.value = savedState.page
  pageSize.value = (savedState.pageSize ?? 20)
}

watch(
  [quickFilterValues, quickLinkLabels, filters, appliedFilters, sortField, sortDirection, page, pageSize],
  persistListState,
  { deep: true },
)
const gridStorageKey = computed(() => `ztx:list-layout:${localStorage.getItem('ztx-current-user-id') ?? 'local'}:${doctype.value}`)

const visibleFields = computed(() => {
  const all = definition.value?.fields ?? []
  const names = definition.value?.list.columns ?? []
  return names.map(name => all.find(field => field.name === name)).filter((field): field is RuntimeField => !!field)
})
const filterableFields = computed(() => {
  const current = definition.value
  return current
    ? current.fields.filter(field => current.list.filters.includes(field.name))
    : []
})

function quickFilterType(fieldName: string): string {
  const field = definition.value?.fields.find(item => item.name === fieldName)
  if (!field) return 'text'
  if (field.type === 'link' || field.type === 'date' || field.type === 'select') return field.type
  if (['money', 'quantity', 'decimal'].includes(field.type)) return 'number'
  return 'text'
}

function quickFilterClass(fieldName: string): string {
  return 'quick-filter-field quick-filter-field--' + quickFilterType(fieldName)
}

function selectFilterOptions(field?: RuntimeField) {
  return [
    { value: '', label: field?.label ?? field?.name ?? '请选择' },
    ...getFieldOptionOptions(field?.dictionary, field?.options ?? [], { includeDisabled: true }, dictionaryScopeKey.value),
  ]
}

function displayFieldValue(record: DocumentRecord, field: RuntimeField): unknown {
  if (field.type === 'date') {
    const value = record[field.name]
    return typeof value === 'string' ? formatDateValue(value) : ''
  }
  return record[field.name + '_display'] ?? record[field.name] ?? ''
}

const columns = computed(() => {
  const fieldColumns = visibleFields.value.map(field => {
  const isIdentifier = definition.value?.identifierField === field.name
  const canNavigate = isIdentifier || (field.type === 'link' && !!field.target)
  const hasDictionary = !!field.dictionary
  const numeric = ['money', 'quantity', 'decimal'].includes(field.type)
  const widthLimits = listColumnWidthLimits(field.type)
  return {
    id: field.name,
    meta: { align: numeric ? 'right' : field.type === 'date' ? 'center' : 'left', tabularNums: numeric || field.type === 'date' },
    accessorFn: (row: DocumentRecord) => displayFieldValue(row, field),
    header: field.label || field.name,
    size: inferListColumnWidth(field, rows.value.map(record => displayFieldValue(record, field))),
    minSize: widthLimits.min,
    maxSize: widthLimits.max,
    enableSorting: definition.value?.list.sort.includes(field.name) ?? false,
    cell: field.type === 'date'
      ? ({ row }: { row: { original: DocumentRecord } }) => displayFieldValue(row.original, field)
      : hasDictionary
      ? ({ row }: { row: { original: DocumentRecord } }) => {
          const record = row.original
          const value = String(record[field.name] ?? '')
          const translated = getOptionLabel(field.dictionary, value, dictionaryScopeKey.value)
          const label = translated !== value ? translated : String(record[field.name + '_display'] ?? value)
          return value ? h('div', { class: 'flex h-5 items-center' }, [h(ZStatusTag, { status: value, label, class: '!min-h-5 !py-0' })]) : ''
        }
      : canNavigate ? ({ row }: { row: { original: DocumentRecord } }) => {
          const record = row.original
          const targetDoctype = isIdentifier ? doctype.value : field.target
          const targetId = isIdentifier ? record.id : record[field.name]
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
  })
  const configuredActions = definition.value?.list.actions ?? []
  if (!slots['row-actions'] && (!configuredActions.length || !listDataSource.value.runAction)) return fieldColumns
  return [...fieldColumns, {
    id: '__row_actions',
    header: '操作',
    size: 176,
    minSize: 148,
    maxSize: 280,
    enableSorting: false,
    cell: ({ row }: { row: { original: DocumentRecord } }) => {
      if (slots['row-actions']) {
        return h('div', { class: 'flex items-center gap-1 whitespace-nowrap' }, slots['row-actions']?.({ record: row.original }) ?? [])
      }
      return h('div', { class: 'flex items-center gap-1 whitespace-nowrap' },
        configuredActions
          .filter(action => isListActionVisible(action, row.original))
          .map(action => h(ZButton, {
            key: action.name,
            variant: 'ghost',
            size: 'sm',
            disabled: busy.value || !!actionBusyKey.value,
            onClick: () => void runListAction(action, row.original),
          }, () => action.label)),
      )
    },
  }]
})

async function load() {
  const request = listRequestLifecycle.begin()
  const requestedDoctype = doctype.value
  const requestedDataSource = listDataSource.value
  const requestedDictionaryScopeKey = dictionaryScopeKey.value
  const requestedPage = pageSize.value === 0 ? 1 : page.value
  if (page.value !== requestedPage) page.value = requestedPage
  const requestedPageSize = pageSize.value
  if (!requestedDoctype) return
  const isCurrentRequest = () =>
    listRequestLifecycle.isCurrent(request) &&
    doctype.value === requestedDoctype &&
    listDataSource.value === requestedDataSource &&
    dictionaryScopeKey.value === requestedDictionaryScopeKey
  busy.value = true
  error.value = ''
  try {
    if (!definition.value || normalizeDoctypeKey(definition.value.doctype) !== normalizeDoctypeKey(requestedDoctype)) {
      const meta = await listMetadataLoader.load(
        requestedDoctype,
        requestedDataSource,
        doctypeName => requestedDataSource.getMetadata(doctypeName),
      )
      if (!isCurrentRequest()) return
      // 多个生命周期入口可能同时请求元数据；较晚返回的请求不能覆盖用户已经输入的快速搜索条件。
      if (!definition.value || normalizeDoctypeKey(definition.value.doctype) !== normalizeDoctypeKey(requestedDoctype)) {
        definition.value = normalizeMetadata(meta.metadata)
        quickFilterValues.value = Object.fromEntries(definition.value.list.quickFilters.map(fieldName => [fieldName, quickFilterValues.value[fieldName] ?? '']))
        quickLinkOptions.value = {}
        // 恢复的关联字段显示名称属于已保存的列表查询状态，加载 Metadata 时不能清空。
        if (route.name === 'metadata-list') workspace.updateTabTitle(route.path, definition.value.label || requestedDoctype)
        if (sortField.value && !definition.value.list.sort.includes(sortField.value)) sortField.value = ''
      }
    }
    if (definition.value && normalizeDoctypeKey(definition.value.doctype) === normalizeDoctypeKey(requestedDoctype)) {
      await loadFieldOptionDictionaries(definition.value.fields, requestedDataSource.dictionaries)
      if (!isCurrentRequest()) return
    }
    const query = {
      page: requestedPage,
      pageSize: requestedPageSize,
      filters: combinedFilters.value.children.length ? combinedFilters.value : undefined,
      sortField: sortField.value || undefined,
      sortDirection: sortDirection.value,
    }
    let result = await requestedDataSource.list(requestedDoctype, query)
    if (!isCurrentRequest()) return
    const correctedPage = getCorrectedListPage(requestedPage, requestedPageSize, result.total)
    if (correctedPage !== undefined) {
      // 分页修正属于当前读取请求的一部分，不重新进入 load()，避免重复启动请求代次与忙碌状态。
      page.value = correctedPage
      result = await requestedDataSource.list(requestedDoctype, { ...query, page: correctedPage })
      if (!isCurrentRequest()) return
    }
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (isCurrentRequest()) {
      error.value = formatApiError(cause)
      emit('load-error', error.value)
    }
  } finally {
    if (isCurrentRequest()) {
      busy.value = false
      if (!error.value) emit('load-success')
    }
  }
}

function refresh() {
  void load()
}

defineExpose({ refresh })

function searchNow() {
  if (searchTimer) clearTimeout(searchTimer)
  page.value = 1
  void load()
}
function setQuickFilter(field: string, value: string) {
  // Given 关联字段的候选搜索尚未完成，When 用户修改或选定字段值，Then 旧候选结果不得覆盖新的选择状态。
  quickLinkSearchLifecycle.invalidate(field)
  quickFilterValues.value = { ...quickFilterValues.value, [field]: value }
  if (!value.trim()) {
    searchNow()
    return
  }
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(searchNow, 300)
}
function invalidateQuickLinkSearches() {
  quickLinkSearchLifecycle.invalidateAll()
}
async function searchQuickLink(field: RuntimeField, query: string) {
  if (!field.target) return
  const requestedDataSource = listDataSource.value
  const requestedDictionaryScopeKey = dictionaryScopeKey.value
  const request = quickLinkSearchLifecycle.begin(field.name)
  const isCurrentSearch = () =>
    listDataSource.value === requestedDataSource &&
    dictionaryScopeKey.value === requestedDictionaryScopeKey &&
    quickLinkSearchLifecycle.isCurrent(field.name, request)
  try {
    const result = await requestedDataSource.searchReferences(field.target, query)
    // Given 连续触发关联搜索或切换数据源，When 较早请求晚返回，Then 不覆盖当前候选项。
    if (!isCurrentSearch()) return
    quickLinkOptions.value = { ...quickLinkOptions.value, [field.name]: result.items }
  } catch {
    if (!isCurrentSearch()) return
    quickLinkOptions.value = { ...quickLinkOptions.value, [field.name]: [] }
  }
}
function isListActionVisible(action: RuntimeListAction, record: DocumentRecord): boolean {
  const condition = action.visibleWhen
  if (!condition) return true
  const value = String(record[condition.field] ?? '')
  if (condition.equals !== undefined && value !== condition.equals) return false
  if (condition.values?.length && !condition.values.includes(value)) return false
  return true
}

async function runListAction(action: RuntimeListAction, record: DocumentRecord) {
  if (actionBusyKey.value) return
  const requestedDataSource = listDataSource.value
  const requestedDoctype = doctype.value
  const requestedDictionaryScopeKey = dictionaryScopeKey.value
  const isCurrentAction = () =>
    listDataSource.value === requestedDataSource &&
    doctype.value === requestedDoctype &&
    dictionaryScopeKey.value === requestedDictionaryScopeKey
  if (action.confirmation) {
    const confirmed = await confirmAction({
      title: action.confirmation.title,
      description: action.confirmation.description,
      confirmLabel: action.confirmation.confirmLabel ?? action.label,
      tone: action.confirmation.tone ?? 'primary',
    })
    if (!confirmed || !isCurrentAction()) return
  }
  const runAction = requestedDataSource.runAction
  if (!runAction || !isCurrentAction()) return
  actionBusyKey.value = String(record.id ?? action.name)
  actionCredential.value = null
  error.value = ''
  try {
    const result = await runAction(requestedDoctype, action.name, record)
    if (!isCurrentAction()) return
    if (result?.oneTimeCredential) actionCredential.value = result.oneTimeCredential
    notify({ title: result?.message ?? action.label, tone: 'success' })
    await load()
  } catch (cause) {
    if (isCurrentAction()) error.value = formatApiError(cause)
  } finally {
    if (isCurrentAction()) actionBusyKey.value = ''
  }
}

async function copyActionCredential() {
  if (!actionCredential.value) return
  try {
    await navigator.clipboard.writeText(actionCredential.value.value)
    notify({ title: '凭据已复制', tone: 'success' })
  } catch {
    error.value = '无法访问剪贴板，请手动复制凭据。'
  }
}

function documentPath(targetDoctype: string, id?: string) {
  const customBase = targetDoctype === doctype.value ? documentRouteBase.value : ''
  if (!id && customBase) return customBase + '/new'
  const base = customBase || '/developer/documents/' + encodeURIComponent(targetDoctype)
  return id ? base + '/' + encodeURIComponent(id) : base
}

function openDocument(targetDoctype: string, id: string) {
  // Given 用户从列表打开单据，When 路由切换可能触发整页历史恢复，Then 先同步保存当前列表查询状态。
  persistListState()
  void router.push(documentPath(targetDoctype, id))
}

function exportRows(
  source: DocumentRecord[],
  scope: 'selected' | 'page' | 'all',
  context: { doctype?: string; fields?: RuntimeField[]; label?: string } = {},
) {
  if (!source.length) return
  const fields = context.fields ?? visibleFields.value
  const exportDoctype = context.doctype ?? doctype.value
  const workbook = createXlsxWorkbook(
    fields.map(field => field.label || field.name),
    source.map(row => fields.map(field => displayFieldValue(row, field))),
    context.label ?? definition.value?.label ?? exportDoctype,
  )
  const blob = new Blob([workbook.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = exportDoctype + '-' + scope + '.xlsx'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

async function exportAllRows() {
  if (busy.value || exportingAll.value || total.value <= 0) return
  // 导出时固定本次数据源、查询条件与列定义；即使用户切换标签或修改筛选，也不混合不同数据源的结果。
  const exportDataSource = listDataSource.value
  const exportDictionaryScopeKey = dictionaryScopeKey.value
  const exportDoctype = doctype.value
  const exportFields = [...visibleFields.value]
  const exportLabel = definition.value?.label || exportDoctype
  const exportFilters = combinedFilters.value.children.length
    ? JSON.parse(JSON.stringify(combinedFilters.value)) as FilterGroup
    : undefined
  const exportSortField = sortField.value || undefined
  const exportSortDirection = sortDirection.value
  const allRowsAlreadyLoaded = pageSize.value === 0
  const loadedRows = [...rows.value]
  const loadedTotal = total.value
  exportOpen.value = false
  exportingAll.value = true
  try {
    let exportItems: DocumentRecord[]
    if (allRowsAlreadyLoaded) {
      // 分页器已经显示全部数据时直接复用完整列表，避免为同一结果重复请求服务端。
      exportItems = loadedRows
      if (exportItems.length !== loadedTotal) {
        throw new Error(`当前已加载数据不完整：应有 ${loadedTotal} 条，实际显示 ${exportItems.length} 条。请刷新后重试。`)
      }
    } else {
      const result = await exportDataSource.list(exportDoctype, {
        page: 1,
        pageSize: 0,
        filters: exportFilters,
        sortField: exportSortField,
        sortDirection: exportSortDirection,
      })
      if (listDataSource.value !== exportDataSource || dictionaryScopeKey.value !== exportDictionaryScopeKey) {
        throw new Error('导出期间数据源或数据范围发生变化，请重新导出。')
      }
      exportItems = result.items
      if (exportItems.length !== result.total) {
        throw new Error(`导出结果数量不完整：应有 ${result.total} 条，实际收到 ${exportItems.length} 条。请刷新后重试。`)
      }
    }
    if (!exportItems.length) {
      notify({ title: '没有可导出的查询结果', tone: 'info' })
      return
    }
    exportRows(exportItems, 'all', {
      doctype: exportDoctype,
      fields: exportFields,
      label: exportLabel,
    })
    notify({
      title: '导出完成',
      description: `已导出全部查询结果，共 ${exportItems.length} 条记录。`,
      tone: 'success',
    })
  } catch (cause) {
    const description = cause instanceof Error && cause.name === 'Error'
      ? cause.message
      : formatApiError(cause)
    notify({ title: '导出失败', description, tone: 'danger' })
  } finally {
    exportingAll.value = false
  }
}
function clearFilters() {
  filters.value = { type: 'group', logic: 'and', children: [] }
  appliedFilters.value = { type: 'group', logic: 'and', children: [] }
  filtersOpen.value = false
  searchNow()
}
function clearAllFilters() {
  invalidateQuickLinkSearches()
  filters.value = { type: 'group', logic: 'and', children: [] }
  appliedFilters.value = { type: 'group', logic: 'and', children: [] }
  quickFilterValues.value = Object.fromEntries((definition.value?.list.quickFilters ?? []).map(fieldName => [fieldName, '']))
  quickLinkLabels.value = {}
  filtersOpen.value = false
  searchNow()
}
function clearQuery() {
  invalidateQuickLinkSearches()
  quickFilterValues.value = Object.fromEntries((definition.value?.list.quickFilters ?? []).map(fieldName => [fieldName, '']))
  quickLinkLabels.value = {}
  filters.value = { type: 'group', logic: 'and', children: [] }
  appliedFilters.value = { type: 'group', logic: 'and', children: [] }
  sortField.value = ''
  sortDirection.value = 'desc'
  filtersOpen.value = false
  moreOpen.value = false
  exportOpen.value = false
  searchNow()
}
function applyFilters() {
  if (!filtersValid.value) return
  appliedFilters.value = JSON.parse(JSON.stringify(filters.value)) as FilterGroup
  filtersOpen.value = false
  searchNow()
}
function changeSort(next: SortingState) {
  const first = next[0]
  sortField.value = first?.id ?? ''
  sortDirection.value = first?.desc ? 'desc' : 'asc'
  searchNow()
}
function changePage(target: number) {
  if (Number.isInteger(target) && target >= 1 && target <= pageCount.value && target !== page.value) {
    page.value = target
    void load()
  }
}
function changePageSize(target: number) {
  if (Number.isInteger(target) && target >= 0 && target <= 100 && target !== pageSize.value) {
    pageSize.value = target
    page.value = 1
    void load()
  }
}
const pageCount = computed(() => pageSize.value === 0 ? 1 : Math.max(1, Math.ceil(total.value / pageSize.value)))
const activeListDoctype = ref(route.name === 'metadata-list' ? doctype.value : '')
watch([() => route.name, doctype], ([routeName, nextDoctype]) => {
  // 从列表切到单据表单时，路由参数会暂时变化；不能把列表查询状态当作切换 DocType 清空。
  if (routeName !== 'metadata-list' || !nextDoctype || activeListDoctype.value === nextDoctype) return
  activeListDoctype.value = nextDoctype
  const savedState = readSavedListState(nextDoctype)
  invalidateQuickLinkSearches()
  definition.value = null
  filters.value = savedState?.filters
    ? JSON.parse(JSON.stringify(savedState.filters)) as FilterGroup
    : { type: 'group', logic: 'and', children: [] }
  appliedFilters.value = savedState?.appliedFilters
    ? JSON.parse(JSON.stringify(savedState.appliedFilters)) as FilterGroup
    : { type: 'group', logic: 'and', children: [] }
  quickFilterValues.value = { ...(savedState?.quickFilterValues ?? {}) }
  quickLinkOptions.value = {}
  quickLinkLabels.value = { ...(savedState?.quickLinkLabels ?? {}) }
  sortField.value = savedState?.sortField ?? ''
  sortDirection.value = savedState?.sortDirection ?? 'desc'
  rows.value = []
  page.value = savedState?.page ?? 1
  pageSize.value = normalizeListPageSize(savedState?.pageSize)
  void load()
})
// Given 列表 Tab 从表单重新激活，When 页面恢复，Then 保留查询条件与已选记录并重新向服务端读取当前页。
onActivated(() => {
  restoreListState()
  void load()
})
onDeactivated(() => {
  listRequestLifecycle.invalidate()
  invalidateQuickLinkSearches()
  persistListState()
})
onUnmounted(() => {
  listRequestLifecycle.invalidate()
  invalidateQuickLinkSearches()
  persistListState()
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <section class="flex h-full min-h-0 w-full max-w-none flex-1 flex-col gap-2 text-ztx-text">
    <header class="flex min-w-0 items-start gap-2">
      <div v-if="definition?.list.quickFilters.length" data-testid="list-quick-search" class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <div
          v-for="fieldName in definition.list.quickFilters"
          :key="fieldName"
          :data-quick-filter-field="fieldName"
          :data-quick-filter-type="quickFilterType(fieldName)"
          :class="quickFilterClass(fieldName)"
        >
          <ZLinkSelect
            v-if="definition.fields.find(field => field.name === fieldName)?.type === 'link'"
            :model-value="quickFilterValues[fieldName] ?? ''"
            :display-value="quickLinkLabels[fieldName] ?? ''"
            :options="quickLinkOptions[fieldName] ?? []"
            :placeholder="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            :aria-label="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            @search="searchQuickLink(definition.fields.find(field => field.name === fieldName)!, $event)"
            @update:modelValue="setQuickFilter(fieldName, $event)"
            @select="quickLinkLabels[fieldName] = $event.label"
          />
          <ZSelect
            v-else-if="definition.fields.find(field => field.name === fieldName)?.type === 'select'"
            :model-value="quickFilterValues[fieldName] ?? ''"
            :options="selectFilterOptions(definition.fields.find(field => field.name === fieldName))"
            :aria-label="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            trigger-class="w-full"
            @update:modelValue="setQuickFilter(fieldName, $event)"
          />
          <ZDatePicker
            v-else-if="definition.fields.find(field => field.name === fieldName)?.type === 'date'"
            class="w-full"
            :model-value="quickFilterValues[fieldName] ?? ''"
            :placeholder="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            :aria-label="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            @update:modelValue="setQuickFilter(fieldName, $event)"
            @enter="searchNow"
          />
          <ZInput
            v-else
            class="w-full"
            :model-value="quickFilterValues[fieldName] ?? ''"
            :type="['money', 'quantity', 'decimal'].includes(definition.fields.find(field => field.name === fieldName)?.type ?? '') ? 'number' : 'text'"
            :step="numberInputStep(definition.fields.find(field => field.name === fieldName))"
            :show-stepper="definition.fields.find(field => field.name === fieldName)?.showStepper"
            :placeholder="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            :aria-label="definition.fields.find(field => field.name === fieldName)?.label ?? fieldName"
            @input="setQuickFilter(fieldName, $event)"
            @enter="searchNow"
          />
        </div>
      </div>
      <div v-else data-testid="list-quick-search" class="min-w-0 flex-1" />
      <div data-testid="list-toolbar-actions" class="ml-auto flex shrink-0 items-center justify-end gap-1">
        <div class="inline-flex h-ztx-icon-button items-center overflow-hidden rounded-ztx-sm border border-ztx-border bg-ztx-surface">
          <ZPopover v-model:open="filtersOpen" label="筛选" content-label="筛选条件" content-class="!w-[500px] !max-w-[calc(100vw-1rem)] !gap-2.5 !p-3" trigger-class="!w-auto !px-0" :disabled="busy" align="end" side="bottom">
          <template #trigger>
            <span class="inline-flex h-ztx-control-sm items-center gap-1.5 px-2 text-ztx-caption text-ztx-text-secondary hover:bg-ztx-surface-soft">
              <Filter :size="14" />
              <span>筛选</span>
              <span v-if="activeFilterCount" class="min-w-4 rounded-full bg-ztx-surface-soft px-1 text-center text-ztx-caption leading-4 tabular-nums text-ztx-primary-strong">{{ activeFilterCount }}</span>
            </span>
          </template>
          <template v-if="definition">
            <FilterBuilder v-model="filters" :fields="filterableFields" :data-source="listDataSource" />
            <div class="flex items-center justify-between gap-2 border-t border-ztx-border pt-3">
              <p v-if="!filtersValid" class="text-ztx-caption text-ztx-muted" role="status">请补全每条筛选条件的字段和筛选值。</p>
              <div class="ml-auto flex justify-end gap-2">
                <ZButton variant="secondary" size="sm" @click="clearFilters">清除筛选</ZButton>
                <ZButton size="sm" :disabled="busy || !filtersValid" @click="applyFilters">应用筛选</ZButton>
              </div>
            </div>
          </template>
          </ZPopover>
          <button v-if="activeFilterCount" type="button" aria-label="清除所有筛选条件"  class="grid size-7 place-items-center border-l border-ztx-border text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none" :disabled="busy" @click="clearAllFilters">
            <X :size="14" />
          </button>
        </div>
        <ZDropdownMenu v-model:open="moreOpen" label="更多" :disabled="busy" align="end">
          <template #trigger><MoreHorizontal :size="17" /></template>
          <ZDropdownMenuItem @select="clearQuery()">清除查询条件</ZDropdownMenuItem>
        </ZDropdownMenu>
        <ZButton v-if="props.showCreate" size="sm" @click="router.push(documentPath(doctype))">
          <Plus :size="16" /> 新建
        </ZButton>
      </div>
    </header>

    <div v-if="actionCredential" class="flex min-w-0 flex-wrap items-center gap-3 rounded-ztx-md border border-ztx-border bg-ztx-surface-warm p-3" data-testid="one-time-credential" role="status">
      <div class="min-w-0 flex-1">
        <strong class="block text-ztx-body">{{ actionCredential.label }}</strong>
        <code class="mt-1 block break-all font-mono text-ztx-caption">{{ actionCredential.value }}</code>
        <p class="mt-1 text-ztx-caption text-ztx-muted">此凭据仅显示本次结果，请立即复制并安全交付。</p>
      </div>
      <ZButton variant="secondary" size="sm" @click="copyActionCredential">复制凭据</ZButton>
    </div>
    <ZAlert v-if="error && rows.length" tone="error" role="alert">{{ error }}</ZAlert>

    <ZDataGrid class="min-h-0 flex-1" :data="rows" :columns="columns" :page-size="100" :searchable="false" :show-pagination="false" :show-summary="false"
      :show-row-number="true" :row-number-offset="(page - 1) * pageSize" :storage-key="gridStorageKey" :pinned-columns="definition?.list.pinnedColumns ?? []" :sorting="sorting" :manual-sorting="true"
      :preserve-selection-on-data-change="true" :selected-rows="selectedRows"
      @sort-change="changeSort" @selection-rows="selectedRows = $event">
      <template #empty-state>
        <div v-if="busy" class="flex flex-col gap-4 px-4 py-5" role="status" aria-label="正在加载列表" aria-busy="true">
          <slot name="loading-state">
            <span class="text-ztx-caption text-ztx-muted">正在加载列表</span>
            <div v-for="row in 5" :key="row" class="grid grid-cols-4 items-center gap-4">
              <ZSkeleton width="72%" />
              <ZSkeleton width="88%" />
              <ZSkeleton width="64%" />
              <ZSkeleton width="80%" />
            </div>
          </slot>
        </div>
        <slot v-else-if="error" name="error-state" :error="error" :retry="load">
          <ZEmptyState kind="error" :description="error">
            <template #action>
              <ZButton variant="secondary" size="sm" @click="load()">重试</ZButton>
            </template>
          </ZEmptyState>
        </slot>
        <slot v-else-if="activeFilterCount" name="filtered-empty-state" :clear="clearQuery">
          <ZEmptyState kind="search">
            <template #action>
              <ZButton variant="secondary" size="sm" @click="clearQuery">清除搜索条件</ZButton>
            </template>
          </ZEmptyState>
        </slot>
        <slot v-else name="empty-state">
          <ZEmptyState kind="empty" />
        </slot>
      </template>
    </ZDataGrid>

    <footer data-testid="list-footer" class="flex min-w-0 min-h-12 items-center gap-2 overflow-x-auto px-1 py-2 text-ztx-caption text-ztx-muted">
      <ZPagination
        data-testid="list-pagination"
        class="shrink-0"
        compact
        allow-all
        :page="page"
        :page-size="pageSize"
        :total="total"
        :selected-count="selectedRows.length"
        :disabled="busy"
        aria-label="列表分页"
        @update:page="changePage"
        @update:page-size="changePageSize"
      />
      <div data-testid="list-footer-actions" class="flex shrink-0 items-center gap-1">
        <ZDropdownMenu
          v-model:open="exportOpen"
          :label="exportingAll ? '正在导出全部查询结果' : '导出'"
          :disabled="busy || exportingAll || !rows.length"
          align="end"
          side="top"
          trigger-class="!h-ztx-control !w-ztx-control"
        >
          <template #trigger>
            <RefreshCw v-if="exportingAll" :size="16" class="animate-spin" />
            <Download v-else :size="16" />
          </template>
          <ZDropdownMenuItem v-if="pageSize !== 0" @select="exportRows(rows, 'page')">导出当前页</ZDropdownMenuItem>
          <ZDropdownMenuItem v-if="selectedRows.length" @select="exportRows(selectedRows, 'selected')">
            导出已选记录（{{ selectedRows.length }}）
          </ZDropdownMenuItem>
          <ZDropdownMenuItem @select="exportAllRows">
            导出全部查询结果（{{ total }}）
          </ZDropdownMenuItem>
        </ZDropdownMenu>
        <ZIconButton label="刷新" button-class="!h-ztx-control !w-ztx-control" :disabled="busy" @click="load()">
          <RefreshCw :size="16" />
        </ZIconButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
/* 快速搜索按字段类型分配空间：关联选择与文本搜索优先获得宽度，日期居中，枚举状态保持紧凑。 */
.quick-filter-field {
  min-width: 0;
  flex: 1 1 180px;
}
.quick-filter-field--link {
  min-width: 200px;
  max-width: 360px;
  flex: 2 1 240px;
}
.quick-filter-field--text {
  min-width: 180px;
  max-width: 360px;
  flex: 2 1 220px;
}
.quick-filter-field--date {
  min-width: 150px;
  max-width: 240px;
  flex: 1 1 170px;
}
.quick-filter-field--select {
  min-width: 128px;
  max-width: 180px;
  flex: 1 1 140px;
}
.quick-filter-field--number {
  min-width: 140px;
  max-width: 220px;
  flex: 1 1 160px;
}
</style>