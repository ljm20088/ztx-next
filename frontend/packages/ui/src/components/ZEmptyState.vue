<script setup lang="ts">
import { computed } from 'vue'
import { AlertCircle, Inbox, LoaderCircle, Search } from 'lucide-vue-next'

type EmptyStateKind = 'empty' | 'search' | 'error' | 'loading'

const props = defineProps<{
  kind: EmptyStateKind
  title?: string
  description?: string
}>()

const copy = {
  empty: { title: '暂无数据', description: '当前列表还没有记录。', icon: 'inbox' },
  search: { title: '未找到匹配记录', description: '请调整搜索条件或清除筛选后重试。', icon: 'search' },
  error: { title: '加载失败', description: '暂时无法获取数据，请检查网络后重试。', icon: 'error' },
  loading: { title: '正在加载', description: '正在获取最新数据，请稍候。', icon: 'loading' },
} satisfies Record<EmptyStateKind, { title: string; description: string; icon: string }>

const content = computed(() => copy[props.kind])
const titleText = computed(() => props.title ?? content.value.title)
const descriptionText = computed(() => props.description ?? content.value.description)
</script>

<template>
  <div
    data-empty-state
    class="flex min-h-36 flex-col items-center justify-center gap-2 px-4 py-8 text-center"
    :class="kind === 'error' ? 'text-ztx-danger' : 'text-ztx-muted'"
    :role="kind === 'error' ? 'alert' : 'status'"
    :aria-busy="kind === 'loading' ? 'true' : undefined"
    aria-atomic="true"
  >
    <span
      data-empty-icon
      :data-icon="content.icon"
      class="mb-1 inline-grid size-9 place-items-center rounded-full"
      :class="kind === 'error' ? 'bg-ztx-danger/10 text-ztx-danger' : 'bg-ztx-surface-soft text-ztx-muted'"
      aria-hidden="true"
    >
      <Inbox v-if="kind === 'empty'" :size="20" />
      <Search v-else-if="kind === 'search'" :size="20" />
      <AlertCircle v-else-if="kind === 'error'" :size="20" />
      <LoaderCircle v-else :size="20" class="animate-spin" />
    </span>
    <h3 class="m-0 text-ztx-body font-semibold text-ztx-text">{{ titleText }}</h3>
    <p class="m-0 max-w-md break-words [overflow-wrap:anywhere] text-ztx-caption leading-relaxed text-ztx-muted">{{ descriptionText }}</p>
    <div v-if="$slots.action" class="mt-2">
      <slot name="action" />
    </div>
  </div>
</template>
