<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ZButton from './ZButton.vue'
import ZInput from './ZInput.vue'
import ZSelect, { type ZSelectOption } from './ZSelect.vue'

const props = withDefaults(defineProps<{
  page: number
  pageSize: number
  total: number
  disabled?: boolean
  pageSizeOptions?: number[]
  showTotal?: boolean
  showPageSize?: boolean
  showQuickJumper?: boolean
  ariaLabel?: string
  compact?: boolean
  allowAll?: boolean
}>(), {
  disabled: false,
  pageSizeOptions: () => [10, 20, 50, 100],
  showTotal: true,
  showPageSize: true,
  showQuickJumper: true,
  ariaLabel: '分页',
  compact: false,
  allowAll: false,
})

const emit = defineEmits<{
  'update:page': [page: number]
  'update:pageSize': [pageSize: number]
}>()

const pageCount = computed(() => props.pageSize === 0
  ? 1
  : Math.max(1, Math.ceil(Math.max(0, props.total) / Math.max(1, props.pageSize))))
const currentPage = computed(() => Math.min(pageCount.value, Math.max(1, Math.trunc(props.page) || 1)))
const pageNumbers = computed(() => {
  const count = Math.min(props.compact ? 3 : 5, pageCount.value)
  const start = Math.max(1, Math.min(currentPage.value - 2, pageCount.value - count + 1))
  return Array.from({ length: count }, (_, index) => start + index)
})
const pageSizeOptions = computed<ZSelectOption[]>(() => {
  const values = [...new Set([...props.pageSizeOptions, props.pageSize])]
    .filter(value => Number.isInteger(value) && value > 0)
    .sort((a, b) => a - b)
  return values.map(value => ({ value: String(value), label: value + ' 条/页' }))
})
const jumpValue = ref(String(currentPage.value))
const pageSizeDraft = ref(String(props.pageSize))

watch(currentPage, value => {
  jumpValue.value = String(value)
})
watch(() => props.pageSize, value => {
  pageSizeDraft.value = String(value)
})

function goToPage(nextPage: number) {
  if (props.disabled || !Number.isInteger(nextPage)) return
  if (nextPage < 1 || nextPage > pageCount.value || nextPage === currentPage.value) return
  emit('update:page', nextPage)
}

function changePageSize(value: string) {
  const nextSize = Number(value)
  if (props.disabled || !Number.isInteger(nextSize) || nextSize <= 0 || nextSize === props.pageSize) return
  emit('update:pageSize', nextSize)
}

function commitPageSize() {
  if (props.disabled || !props.allowAll) return
  const value = pageSizeDraft.value.trim()
  if (!/^(0|[1-9]\d*)$/.test(value)) {
    pageSizeDraft.value = String(props.pageSize)
    return
  }
  const nextSize = Number(value)
  if (!Number.isSafeInteger(nextSize) || nextSize > 100) {
    pageSizeDraft.value = String(props.pageSize)
    return
  }
  if (nextSize !== props.pageSize) emit('update:pageSize', nextSize)
}

function jumpToPage() {
  const nextPage = Number(jumpValue.value.trim())
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > pageCount.value) {
    jumpValue.value = String(currentPage.value)
    return
  }
  goToPage(nextPage)
}
</script>

<template>
  <nav
    class="ztx-pagination flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 text-ztx-caption text-ztx-muted"
    :class="compact ? 'justify-start gap-x-3 gap-y-1' : 'justify-end'"
    :aria-label="ariaLabel"
    data-testid="ztx-pagination"
  >
    <template v-if="compact">
      <span class="whitespace-nowrap tabular-nums" aria-live="polite">第 {{ currentPage }} / {{ pageCount }} 页（{{ total }} 条记录）</span>
      <div class="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          class="ztx-focus-ring inline-flex h-ztx-control w-ztx-control items-center justify-center rounded-ztx-sm text-ztx-text-secondary transition-colors hover:bg-ztx-surface-raised disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="disabled || currentPage <= 1"
          aria-label="上一页"
          @click="goToPage(currentPage - 1)"
        ><span aria-hidden="true">‹</span></button>
        <button
          v-for="number in pageNumbers"
          :key="number"
          type="button"
          class="ztx-focus-ring inline-flex h-ztx-control w-ztx-control items-center justify-center rounded-ztx-sm px-2 tabular-nums transition-colors disabled:cursor-not-allowed"
          :class="number === currentPage ? 'bg-ztx-primary text-ztx-on-primary font-semibold' : 'text-ztx-text-secondary hover:bg-ztx-surface-raised'"
          :disabled="disabled"
          :aria-label="'第 ' + number + ' 页'"
          :aria-current="number === currentPage ? 'page' : undefined"
          @click="goToPage(number)"
        >{{ number }}</button>
        <button
          type="button"
          class="ztx-focus-ring inline-flex h-ztx-control w-ztx-control items-center justify-center rounded-ztx-sm text-ztx-text-secondary transition-colors hover:bg-ztx-surface-raised disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="disabled || currentPage >= pageCount"
          aria-label="下一页"
          @click="goToPage(currentPage + 1)"
        ><span aria-hidden="true">›</span></button>
      </div>
      <label v-if="showPageSize && allowAll" class="inline-flex items-center gap-1 whitespace-nowrap">
        <ZInput
          v-model="pageSizeDraft"
          class="w-14 text-center tabular-nums"
          type="number"
          min="0"
          max="100"
          step="1"
          aria-label="每页条数"
          :disabled="disabled"
          @enter="commitPageSize"
          @blur="commitPageSize"
        />
        <span>/页</span>
      </label>
    </template>
    <template v-else>
      <span v-if="showTotal" class="tabular-nums whitespace-nowrap" aria-live="polite">共 {{ total }} 条</span>
      <ZSelect
        v-if="showPageSize"
        :model-value="String(pageSize)"
        :options="pageSizeOptions"
        :disabled="disabled"
        aria-label="每页条数"
        trigger-class="min-w-24"
        @update:model-value="changePageSize"
      />
      <div class="flex min-w-0 items-center gap-1">
        <ZButton
          variant="secondary"
          size="sm"
          :disabled="disabled || currentPage <= 1"
          aria-label="上一页"
          @click="goToPage(currentPage - 1)"
        >上一页</ZButton>
        <button
          v-for="number in pageNumbers"
          :key="number"
          type="button"
          class="ztx-focus-ring inline-flex h-ztx-control w-ztx-control items-center justify-center rounded-ztx-sm px-2 tabular-nums transition-colors disabled:cursor-not-allowed"
          :class="number === currentPage ? 'bg-ztx-primary text-ztx-on-primary font-semibold' : 'text-ztx-text-secondary hover:bg-ztx-surface-raised'"
          :disabled="disabled"
          :aria-label="'第 ' + number + ' 页'"
          :aria-current="number === currentPage ? 'page' : undefined"
          @click="goToPage(number)"
        >{{ number }}</button>
        <ZButton
          variant="secondary"
          size="sm"
          :disabled="disabled || currentPage >= pageCount"
          aria-label="下一页"
          @click="goToPage(currentPage + 1)"
        >下一页</ZButton>
      </div>
      <span class="whitespace-nowrap tabular-nums">第 {{ currentPage }} / {{ pageCount }} 页</span>
      <label v-if="showQuickJumper" class="inline-flex items-center gap-1 whitespace-nowrap">
        <span>跳至</span>
        <ZInput
          v-model="jumpValue"
          class="w-14 text-center tabular-nums"
          aria-label="跳转页码"
          :disabled="disabled"
          @enter="jumpToPage"
          @blur="jumpToPage"
        />
        <span>页</span>
      </label>
    </template>
  </nav>
</template>
