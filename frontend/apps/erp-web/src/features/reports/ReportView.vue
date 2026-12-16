<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ZButton, ZEmptyState, ZTooltip } from '@ztx/ui'

const route = useRoute()
const reportId = computed(() => String(route.params.reportId ?? ''))
const reportDefinitions: Record<string, { title: string; description: string }> = {
  overview: {
    title: '经营概览',
    description: '跨业务模块经营指标与结果汇总。',
  },
  custom: {
    title: '自定义报表',
    description: '查看已发布的自定义报表定义与查询结果。',
  },
}
const currentReport = computed(() => reportDefinitions[reportId.value] ?? {
  title: '报表详情',
  description: '当前报表的定义与查询结果。',
})
const unavailableSections = ['查询参数', '关键指标', '图表定义', '结果字段']
const exportDisabledReason = '当前报表尚未配置数据集和结果字段，暂不可导出。'
</script>

<template>
  <section data-testid="report-view" class="mx-auto flex w-full max-w-ztx-content-wide flex-col gap-3 text-ztx-text">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h1 class="m-0 text-ztx-page-title">{{ currentReport.title }}</h1>
        <p class="mt-1 text-ztx-caption text-ztx-muted">{{ currentReport.description }}</p>
      </div>
      <ZTooltip :text="exportDisabledReason">
        <span tabindex="0" class="inline-flex rounded-ztx-sm" aria-label="导出报表暂不可用">
          <ZButton variant="secondary" disabled>导出报表</ZButton>
        </span>
      </ZTooltip>
    </header>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-4" aria-label="报表配置状态">
      <ZEmptyState
        kind="empty"
        title="报表尚未配置"
        description="当前环境没有可读取的数据集、查询参数、指标、图表或结果字段。配置完成后将展示真实报表内容；当前不生成模拟数字、默认日期或示例趋势。"
      />
      <div class="mt-3 grid grid-cols-4 gap-2 max-[900px]:grid-cols-2">
        <div
          v-for="section in unavailableSections"
          :key="section"
          class="flex min-w-0 items-center justify-between gap-2 rounded-ztx-sm border border-ztx-border bg-ztx-surface-raised px-3 py-2"
        >
          <span class="truncate text-ztx-caption text-ztx-text-secondary">{{ section }}</span>
          <span class="shrink-0 text-ztx-caption text-ztx-muted">未配置</span>
        </div>
      </div>
    </section>
  </section>
</template>
