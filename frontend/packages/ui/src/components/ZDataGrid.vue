<script setup lang="ts" generic="TData extends Record<string, unknown>">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import ZTooltip from './ZTooltip.vue'
import ZPagination from './ZPagination.vue'
import ZInput from './ZInput.vue'
import ZCheckbox from './ZCheckbox.vue'
import {
  FlexRender,
  functionalUpdate,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useVueTable,
  type ColumnDef,
  type ColumnSizingState,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/vue-table'

const props = withDefaults(defineProps<{
  data: TData[]
  columns: ColumnDef<TData, unknown>[]
  pageSize?: number
  searchable?: boolean
  searchPlaceholder?: string
  showPagination?: boolean
  showSummary?: boolean
  storageKey?: string
  pinnedColumns?: string[]
  sorting?: SortingState
  manualSorting?: boolean
  showRowNumber?: boolean
  rowNumberOffset?: number
  /** 工作区标签重新激活时保留仍存在于新数据集中的行选择。 */
  preserveSelectionOnDataChange?: boolean
  /** 由调用方持有的已选记录，确保 DataGrid 重建后仍能恢复选择。 */
  selectedRows?: TData[]
}>(), {
  pageSize: 20,
  searchable: true,
  searchPlaceholder: '搜索当前列表',
  showPagination: true,
  showSummary: true,
  pinnedColumns: () => [],
  sorting: undefined,
  manualSorting: false,
  showRowNumber: false,
  rowNumberOffset: 0,
  preserveSelectionOnDataChange: false,
  selectedRows: () => [],
})

type ZtxColumnMeta = { align?: 'left' | 'center' | 'right'; tabularNums?: boolean }
function columnMeta(meta: unknown): ZtxColumnMeta {
  return (meta ?? {}) as ZtxColumnMeta
}
function columnAlignmentClass(meta: unknown) {
  const align = columnMeta(meta).align
  return align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
}
function isTabularNumbers(meta: unknown) {
  return columnMeta(meta).tabularNums === true
}
function longTextTitle(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 40 ? value : undefined
}

const emit = defineEmits<{ 'selection-change': [count: number]; 'selection-rows': [rows: TData[]]; 'sort-change': [sorting: SortingState] }>()
const localSorting = ref<SortingState>([])
const globalFilter = ref('')
function stableRowId(row: TData, index: number): string {
  const id = row.id
  return typeof id === 'string' || typeof id === 'number' ? String(id) : String(index)
}
const selectedRowsById = new Map<string, TData>()
const initialRowSelection: RowSelectionState = {}
props.selectedRows.forEach((row, index) => {
  const id = stableRowId(row, index)
  selectedRowsById.set(id, row)
  initialRowSelection[id] = true
})
const rowSelection = ref<RowSelectionState>(initialRowSelection)
function readColumnSizing(): ColumnSizingState {
  if (!props.storageKey) return {}
  try {
    const value = localStorage.getItem(props.storageKey)
    return value ? JSON.parse(value) as ColumnSizingState : {}
  } catch {
    return {}
  }
}
const columnSizing = ref<ColumnSizingState>(readColumnSizing())
const table = useVueTable({
  get data() { return props.data },
  get columns() { return props.columns },
  // Document rows use UUID ids so selection remains attached to the same record when a reactivated list is reloaded.
  getRowId: (row, index) => stableRowId(row, index),
  state: {
    get sorting() { return props.sorting ?? localSorting.value },
    get globalFilter() { return globalFilter.value },
    get rowSelection() { return rowSelection.value },
    get columnSizing() { return columnSizing.value },
  },
  onSortingChange: updater => {
    const next = functionalUpdate(updater, props.sorting ?? localSorting.value)
    if (props.manualSorting) emit('sort-change', next)
    else localSorting.value = next
  },
  onGlobalFilterChange: updater => { globalFilter.value = String(functionalUpdate(updater, globalFilter.value) ?? '') },
  onColumnSizingChange: updater => { columnSizing.value = functionalUpdate(updater, columnSizing.value) },
  onRowSelectionChange: updater => {
    rowSelection.value = functionalUpdate(updater, rowSelection.value)
    const selectedRows = table.getSelectedRowModel().rows
    for (const row of selectedRows) selectedRowsById.set(row.id, row.original)
    for (const id of selectedRowsById.keys()) {
      if (!rowSelection.value[id]) selectedRowsById.delete(id)
    }
    emit('selection-change', Object.values(rowSelection.value).filter(Boolean).length)
    emit('selection-rows', [...selectedRowsById.values()])
  },
  defaultColumn: { minSize: 80, size: 160, maxSize: 600 },
  enableColumnResizing: true,
  columnResizeMode: 'onChange',
  enableRowSelection: true,
  sortDescFirst: false,
  manualSorting: props.manualSorting,
  // Server-paginated consumers pass one complete page (or all rows); do not truncate it locally.
  manualPagination: !props.showPagination,
  getCoreRowModel: getCoreRowModel(),
  getFilteredRowModel: getFilteredRowModel(),
  getSortedRowModel: getSortedRowModel(),
  getPaginationRowModel: getPaginationRowModel(),
  initialState: { pagination: { pageSize: props.pageSize } },
})

const displayRowNumberOffset = computed(() =>
  props.rowNumberOffset + (props.showPagination
    ? table.getState().pagination.pageIndex * table.getState().pagination.pageSize
    : 0),
)
const rowNumberWidth = computed(() => Math.max(32, 24 + String(displayRowNumberOffset.value + Math.max(props.data.length, 1)).length * 8))
const gridStyle = computed(() => ({
  '--ztx-grid-row-number-width': rowNumberWidth.value + 'px',
}))
const filteredCount = computed(() => table.getFilteredRowModel().rows.length)
const selectedCount = computed(() => table.getSelectedRowModel().rows.length)
const scrollRegion = ref<HTMLElement | null>(null)
const hasHorizontalOverflow = ref(false)
const canScrollRight = ref(false)
const scrollHint = computed(() => canScrollRight.value ? '可横向滚动查看全部字段' : '已到最右侧，可向左滚动查看')

function updateScrollState() {
  const element = scrollRegion.value
  if (!element) return
  // clientWidth 排除稳定预留的垂直滚动条槽位；浏览器水平 scrollLeft 的真实终点按滚动容器内沿宽度计算。
  const style = window.getComputedStyle(element)
  const borderWidth = (Number.parseFloat(style.borderLeftWidth) || 0) +
    (Number.parseFloat(style.borderRightWidth) || 0)
  const scrollportWidth = element.offsetWidth - borderWidth
  hasHorizontalOverflow.value = element.scrollWidth > scrollportWidth + 1
  canScrollRight.value = element.scrollLeft + scrollportWidth < element.scrollWidth - 1
}

// Given 列表异步加载数据或动态更新列定义，When 表格完成重新渲染，Then 重新计算横向溢出提示。
watch(() => [props.data, props.columns] as const, () => {
  void nextTick(updateScrollState)
}, { flush: 'post' })

let resizeObserver: ResizeObserver | undefined
function handleWindowResize() {
  void nextTick(updateScrollState)
}
onMounted(() => {
  window.addEventListener('resize', handleWindowResize, { passive: true })
  void nextTick(() => {
    updateScrollState()
    const element = scrollRegion.value
    if (element && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateScrollState)
      resizeObserver.observe(element)
      const tableElement = element.querySelector('table')
      if (tableElement) resizeObserver.observe(tableElement)
    }
  })
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  window.removeEventListener('resize', handleWindowResize)
})

watch(() => props.selectedRows, rows => {
  // 选择状态由调用方持有；DataGrid 因工作区标签缓存、重建而重新挂载时从稳定记录 ID 恢复。
  selectedRowsById.clear()
  const nextSelection: RowSelectionState = {}
  rows.forEach((row, index) => {
    const id = stableRowId(row, index)
    selectedRowsById.set(id, row)
    nextSelection[id] = true
  })
  rowSelection.value = nextSelection
})
watch(() => props.storageKey, () => { columnSizing.value = readColumnSizing() })
watch(columnSizing, value => {
  void nextTick(updateScrollState)
  if (!props.storageKey) return
  try { localStorage.setItem(props.storageKey, JSON.stringify(value)) } catch { /* 浏览器存储不可用时不影响表格操作 */ }
}, { deep: true })
watch(() => props.data, async () => {
  if (props.preserveSelectionOnDataChange) {
    // 标签切回后列表会重新请求；只保留仍在当前结果中的稳定行 ID，避免旧数据引用变化清空勾选。
    await nextTick()
    const currentRows = table.getCoreRowModel().rows
    // 保留当前页以外的已选 ID；记录重新出现在当前页时同步为最新对象。
    for (const row of currentRows) {
      if (rowSelection.value[row.id]) selectedRowsById.set(row.id, row.original)
    }
    for (const id of selectedRowsById.keys()) {
      if (!rowSelection.value[id]) selectedRowsById.delete(id)
    }
    emit('selection-change', Object.values(rowSelection.value).filter(Boolean).length)
    emit('selection-rows', [...selectedRowsById.values()])
  } else {
    rowSelection.value = {}
    selectedRowsById.clear()
    emit('selection-change', 0)
    emit('selection-rows', [])
  }
  void nextTick(updateScrollState)
})

function resizeColumn(columnId: string, nextSize: number, minSize: number, maxSize: number) {
  const size = Math.min(maxSize, Math.max(minSize, nextSize))
  table.setColumnSizing(current => ({ ...current, [columnId]: size }))
}

function changePage(page: number) {
  if (Number.isInteger(page) && page >= 1 && page <= Math.max(table.getPageCount(), 1)) {
    table.setPageIndex(page - 1)
  }
}

function changePageSize(pageSize: number) {
  if (!Number.isInteger(pageSize) || pageSize <= 0) return
  table.setPageSize(pageSize)
  table.setPageIndex(0)
}

function toggleRow(rowId: string, checked: boolean) {
  table.getRow(rowId)?.toggleSelected(checked)
}
function togglePage(checked: boolean) {
  table.toggleAllPageRowsSelected(checked)
}
function headerTop(index: number): string {
  return index === 0
    ? '0px'
    : 'calc(' + Array.from({ length: index }, () => 'var(--ztx-grid-header-height)').join(' + ') + ')'
}

function pinnedStyle(columnId: string, header: boolean): CSSProperties | undefined {
  const index = props.pinnedColumns.indexOf(columnId)
  if (index < 0) return undefined
  const businessOffset = props.pinnedColumns.slice(0, index)
    .reduce((width, id) => width + (table.getColumn(id)?.getSize() ?? 0), 0)
  return {
    position: 'sticky',
    left: businessOffset
      ? `calc(var(--ztx-grid-leading-width) + ${businessOffset}px)`
      : 'var(--ztx-grid-leading-width)',
    zIndex: header ? 'var(--ztx-layer-navigation)' : 'var(--ztx-layer-content)',
    background: header ? 'var(--ztx-surface-soft)' : 'inherit',
  }
}
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-col gap-3 text-ztx-body text-ztx-text">
    <div v-if="searchable || showSummary" class="flex flex-wrap items-center justify-between gap-2">
      <div v-if="searchable" class="min-w-48 flex-1">
        <ZInput
          :model-value="globalFilter"
          :placeholder="searchPlaceholder"
          aria-label="搜索列表"
          @update:model-value="table.setGlobalFilter"
        />
      </div>
      <div v-if="showSummary" class="ml-auto flex items-center gap-3 text-ztx-caption text-ztx-muted" aria-live="polite">
        <span>共 {{ filteredCount }} 条</span>
        <span>已选 {{ selectedCount }} 条</span>
      </div>
    </div>

    <div
      ref="scrollRegion"
      role="region"
      aria-label="数据表格，可横向滚动查看全部字段"
      data-testid="data-grid-scroll-region"
      tabindex="0"
      :class="['ztx-grid-scroll-region min-h-0 min-w-0 flex-1 overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface shadow-ztx-card ztx-focus-ring', showRowNumber ? 'ztx-grid-has-row-number' : '']"
      :style="gridStyle"
      @scroll.passive="updateScrollState"
    >
      <table class="w-full border-separate border-spacing-0 table-fixed text-left text-ztx-body" :style="{ tableLayout: 'fixed', width: 'max(100%, calc(' + table.getTotalSize() + 'px + var(--ztx-grid-leading-width)))' }">
        <colgroup>
          <col v-if="showRowNumber" class="ztx-grid-utility-column ztx-grid-row-number-column" :style="{ width: 'var(--ztx-grid-row-number-width)', minWidth: 'var(--ztx-grid-row-number-width)', maxWidth: 'var(--ztx-grid-row-number-width)' }">
          <col class="ztx-grid-utility-column" :style="{ width: 'var(--ztx-grid-utility-width)', minWidth: 'var(--ztx-grid-utility-width)', maxWidth: 'var(--ztx-grid-utility-width)' }">
          <col v-for="column in table.getVisibleLeafColumns()" :key="column.id" :style="{ width: column.getSize() + 'px' }">
          <!-- 固定业务列之后由唯一的填充列吸收剩余宽度，禁止剩余空间分摊到行号 / 复选框列。 -->
          <col class="ztx-grid-fill-column">
        </colgroup>
        <thead class="bg-ztx-surface-soft text-ztx-caption font-semibold text-ztx-muted">
          <tr v-for="(headerGroup, headerGroupIndex) in table.getHeaderGroups()" :key="headerGroup.id" class="ztx-grid-header-row h-ztx-table-header border-b border-ztx-border">
            <th v-if="showRowNumber" scope="col" aria-label="行号" class="ztx-grid-utility-column ztx-grid-row-number-column sticky top-0 left-0 z-30 border-r border-ztx-border bg-ztx-surface-soft px-0 text-center" :style="{ top: headerTop(headerGroupIndex), width: 'var(--ztx-grid-row-number-width)', minWidth: 'var(--ztx-grid-row-number-width)', maxWidth: 'var(--ztx-grid-row-number-width)' }">#</th>
            <th class="ztx-grid-utility-column sticky top-0 z-30 border-r border-ztx-border bg-ztx-surface-soft px-0" :style="{ top: headerTop(headerGroupIndex), left: showRowNumber ? 'var(--ztx-grid-row-number-width)' : '0px', width: 'var(--ztx-grid-utility-width)', minWidth: 'var(--ztx-grid-utility-width)', maxWidth: 'var(--ztx-grid-utility-width)' }">
              <div class="ztx-grid-checkbox-hit-area flex items-center justify-center">
                <ZCheckbox
                  compact
                  :model-value="table.getIsAllPageRowsSelected()"
                  :indeterminate="table.getIsSomePageRowsSelected()"
                  aria-label="选择当前页全部行"
                  @update:model-value="togglePage"
                />
              </div>
            </th>
            <th
              v-for="header in headerGroup.headers"
              :key="header.id"
              :data-column-id="header.column.id"
              :class="['sticky top-0 z-30 relative whitespace-nowrap bg-ztx-surface-soft px-ztx-grid-cell-x py-ztx-grid-cell-y', columnAlignmentClass(header.column.columnDef.meta)]"
              :aria-sort="header.column.getIsSorted() === 'asc' ? 'ascending' : header.column.getIsSorted() === 'desc' ? 'descending' : 'none'"
              :style="{ top: headerTop(headerGroupIndex), width: header.getSize() + 'px', ...pinnedStyle(header.column.id, true) }"
            >
              <div class="relative flex min-w-0 items-center pr-2" :class="{ 'justify-end': columnMeta(header.column.columnDef.meta).align === 'right', 'justify-center': columnMeta(header.column.columnDef.meta).align === 'center' }">
                <button
                  v-if="header.column.getCanSort()"
                  type="button"
                  class="inline-flex min-h-7 items-center gap-1 rounded-ztx-sm px-1 text-inherit transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary ztx-focus-ring"
                  @click="header.column.toggleSorting()"
                >
                  <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
                  <span
                    v-if="header.column.getIsSorted()"
                    aria-hidden="true"
                    class="text-[10px] font-medium text-ztx-primary"
                  >{{ header.column.getIsSorted() === 'asc' ? '↑' : '↓' }}</span>
                </button>
                <FlexRender v-else :render="header.column.columnDef.header" :props="header.getContext()" />
                <span
                  v-if="header.column.getCanResize()"
                  class="column-resize-handle absolute -right-2 top-[-10px] z-30 h-[calc(100%+20px)] w-3 cursor-col-resize touch-none select-none after:absolute after:right-1 after:top-0 after:h-full after:w-px after:bg-ztx-border-hover after:opacity-0 after:content-[''] hover:after:opacity-100 active:after:bg-ztx-primary ztx-focus-ring"
                  role="separator"
                  aria-orientation="vertical"
                  :aria-label="'调整' + (typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id) + '列宽'"
                  :aria-valuenow="header.column.getSize()"
                  :aria-valuemin="header.column.columnDef.minSize ?? 80"
                  :aria-valuemax="header.column.columnDef.maxSize ?? 600"
                  :aria-valuetext="header.column.getSize() + 'px'"
                  tabindex="0"
                  @keydown.left.prevent="resizeColumn(header.column.id, header.column.getSize() - 16, header.column.columnDef.minSize ?? 80, header.column.columnDef.maxSize ?? 600)"
                  @keydown.right.prevent="resizeColumn(header.column.id, header.column.getSize() + 16, header.column.columnDef.minSize ?? 80, header.column.columnDef.maxSize ?? 600)"
                  @mousedown="header.getResizeHandler()($event)"
                  @touchstart="header.getResizeHandler()($event)"
                />
              </div>
            </th>
            <th aria-hidden="true" class="ztx-grid-fill-cell sticky top-0 z-30 bg-ztx-surface-soft" :style="{ top: headerTop(headerGroupIndex) }"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rowPosition) in table.getRowModel().rows"
            :key="row.id"
            :data-selected="row.getIsSelected() ? 'true' : undefined"
            :class="[
              'ztx-grid-row group h-ztx-table-row-compact border-b border-ztx-border last:border-b-0 transition-colors',
              row.getIsSelected()
                ? 'bg-ztx-accent-soft hover:bg-ztx-surface-warm'
                : 'bg-ztx-surface hover:bg-ztx-surface-warm',
            ]"
          >
            <td v-if="showRowNumber" class="ztx-grid-utility-column ztx-grid-row-number-column ztx-grid-utility-cell sticky left-0 z-20 border-r border-ztx-border bg-ztx-surface-soft p-0 text-center text-ztx-caption text-ztx-muted tabular-nums" :style="{ width: 'var(--ztx-grid-row-number-width)', minWidth: 'var(--ztx-grid-row-number-width)', maxWidth: 'var(--ztx-grid-row-number-width)' }">
              <span class="ztx-grid-index-content inline-flex items-center justify-center">{{ displayRowNumberOffset + rowPosition + 1 }}</span>
            </td>
            <td class="ztx-grid-utility-column ztx-grid-utility-cell sticky z-10 border-r border-ztx-border bg-inherit p-0" :style="{ left: showRowNumber ? 'var(--ztx-grid-row-number-width)' : '0px', width: 'var(--ztx-grid-utility-width)', minWidth: 'var(--ztx-grid-utility-width)', maxWidth: 'var(--ztx-grid-utility-width)' }">
              <div class="ztx-grid-checkbox-hit-area flex items-center justify-center">
                <ZCheckbox
                  compact
                  :model-value="row.getIsSelected()"
                  :aria-label="'选择第 ' + (displayRowNumberOffset + rowPosition + 1) + ' 行'"
                  @update:model-value="toggleRow(row.id, $event)"
                />
              </div>
            </td>
            <td
              v-for="cell in row.getVisibleCells()"
              :key="cell.id"
              :data-column-id="cell.column.id"
              :class="['px-3 py-1.5', columnAlignmentClass(cell.column.columnDef.meta)]"
              :style="{ width: cell.column.getSize() + 'px', ...pinnedStyle(cell.column.id, false) }"
            >
              <ZTooltip v-if="longTextTitle(cell.getValue())" :text="longTextTitle(cell.getValue())!">
                <div tabindex="0" class="min-w-0 truncate ztx-focus-ring" :class="{ 'tabular-nums': isTabularNumbers(cell.column.columnDef.meta) }">
                  <FlexRender
                    v-if="cell.column.columnDef.cell"
                    :render="cell.column.columnDef.cell"
                    :props="cell.getContext()"
                  />
                  <span v-else>{{ cell.renderValue() }}</span>
                </div>
              </ZTooltip>
              <div v-else class="min-w-0 truncate" :class="{ 'tabular-nums': isTabularNumbers(cell.column.columnDef.meta) }">
                <FlexRender
                  v-if="cell.column.columnDef.cell"
                  :render="cell.column.columnDef.cell"
                  :props="cell.getContext()"
                />
                <span v-else>{{ cell.renderValue() }}</span>
              </div>
            </td>
            <td aria-hidden="true" class="ztx-grid-fill-cell"></td>
          </tr>
          <tr v-if="table.getRowModel().rows.length === 0">
            <td :colspan="table.getVisibleLeafColumns().length + 2 + (showRowNumber ? 1 : 0)" class="px-ztx-grid-cell-x">
              <slot name="empty-state" :search="globalFilter">暂无数据</slot>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="hasHorizontalOverflow" class="text-right text-ztx-caption text-ztx-muted" aria-live="polite">
      {{ scrollHint }}
    </p>

    <ZPagination
      v-if="showPagination"
      :page="table.getState().pagination.pageIndex + 1"
      :page-size="table.getState().pagination.pageSize"
      :total="filteredCount"
      :show-total="false"
      @update:page="changePage"
      @update:page-size="changePageSize"
    />
  </section>
</template>

<style scoped>
/* DataGrid 使用单一滚动视口；稳定预留滚动条槽位，避免内容溢出时列宽跳动。 */
.ztx-grid-scroll-region {
  --ztx-grid-utility-width: 32px;
  --ztx-grid-row-number-width: 32px;
  --ztx-grid-leading-width: 32px;
  --ztx-grid-row-height: 32px;
  --ztx-grid-header-height: 36px;
  scrollbar-gutter: stable;
}

.ztx-grid-has-row-number {
  --ztx-grid-leading-width: calc(var(--ztx-grid-row-number-width) + var(--ztx-grid-utility-width));
}

/* 最后一列专门吸收容器剩余宽度，业务列与两列结构列不被拉伸。 */
.ztx-grid-fill-column {
  width: auto;
}

.ztx-grid-fill-cell {
  padding: 0;
}

/* 行号与选择列宽度只由 DataGrid 统一变量控制。 */
.ztx-grid-utility-column {
  box-sizing: border-box !important;
  width: var(--ztx-grid-utility-width) !important;
  min-width: var(--ztx-grid-utility-width) !important;
  max-width: var(--ztx-grid-utility-width) !important;
  padding-left: 0 !important;
  padding-right: 0 !important;
}

.ztx-grid-row-number-column {
  width: var(--ztx-grid-row-number-width) !important;
  min-width: var(--ztx-grid-row-number-width) !important;
  max-width: var(--ztx-grid-row-number-width) !important;
}

.ztx-grid-header-row {
  height: var(--ztx-grid-header-height) !important;
}

.ztx-grid-row {
  height: var(--ztx-grid-row-height) !important;
}

.ztx-grid-header-row > th {
  border-bottom: 1px solid var(--ztx-border);
}

.ztx-grid-row > td {
  border-bottom: 1px solid var(--ztx-border);
}

.ztx-grid-row:last-child > td {
  border-bottom: 0;
}

.ztx-grid-utility-cell,
.ztx-grid-index-content,
.ztx-grid-checkbox-hit-area {
  width: var(--ztx-grid-utility-width);
  min-width: var(--ztx-grid-utility-width);
  max-width: var(--ztx-grid-utility-width);
  height: var(--ztx-grid-row-height);
  min-height: var(--ztx-grid-row-height);
}

.ztx-grid-row-number-column .ztx-grid-index-content {
  width: var(--ztx-grid-row-number-width);
  min-width: var(--ztx-grid-row-number-width);
  max-width: var(--ztx-grid-row-number-width);
}

.ztx-grid-checkbox-hit-area :deep(.ztx-checkbox) {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 100%;
  align-items: center;
  justify-content: center;
}

/* Pad / 触控模式：两列与数据行统一 40px，复选框点击热区也达到 40×40px。 */
@media (pointer: coarse) {
  .ztx-grid-scroll-region {
    --ztx-grid-utility-width: 40px;
    --ztx-grid-leading-width: 40px;
    --ztx-grid-row-height: 40px;
    --ztx-grid-header-height: 40px;
  }

  .ztx-grid-has-row-number {
    --ztx-grid-leading-width: calc(var(--ztx-grid-row-number-width) + var(--ztx-grid-utility-width));
  }
}

/* 触屏设备上扩大列宽手柄命中区域，视觉分隔线仍保持在列边界。 */
@media (pointer: coarse) {
  .column-resize-handle {
    width: 40px;
    right: -20px;
  }

  .column-resize-handle::after {
    right: 19px;
    opacity: 1;
  }
}
</style>
