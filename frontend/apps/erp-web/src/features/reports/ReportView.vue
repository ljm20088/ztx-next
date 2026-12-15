<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ZAlert, ZButton, ZEmptyState } from '@ztx/ui'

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
const exportDisabledReason = '当前报表尚未配置数据集和结果字段，暂不可导出。'
</script>

<template>
  <section data-testid="report-view" class="mx-auto flex w-full max-w-[1440px] flex-col gap-3 text-ztx-text">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h1 class="m-0 text-ztx-page-title">{{ currentReport.title }}</h1>
        <p class="mt-1 text-ztx-caption text-ztx-muted">{{ currentReport.description }}</p>
      </div>
      <ZButton variant="secondary" disabled :title="exportDisabledReason">导出报表</ZButton>
    </header>

    <ZAlert tone="info">
      当前环境尚未配置报表数据集、查询参数、指标、图表和结果字段。为避免误导，本页不生成模拟数字、默认日期或示例趋势；配置完成后再展示真实报表内容。
    </ZAlert>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-3.5" aria-label="报表查询条件">
      <div class="mb-2 flex items-center justify-between gap-3">
        <h2 class="m-0 text-ztx-section-title font-semibold">查询条件</h2>
        <span class="text-ztx-caption text-ztx-muted">尚未配置</span>
      </div>
      <ZEmptyState
        kind="empty"
        title="暂无查询参数"
        description="当前报表没有可用的筛选字段定义。"
      />
    </section>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-3.5" aria-label="关键指标">
      <div class="mb-2 flex items-center justify-between gap-3">
        <h2 class="m-0 text-ztx-section-title font-semibold">关键指标</h2>
        <span class="text-ztx-caption text-ztx-muted">KPI</span>
      </div>
      <ZEmptyState
        kind="empty"
        title="暂无指标定义"
        description="报表尚未配置 KPI 指标，当前不展示占位数值。"
      />
    </section>

    <section class="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1" aria-label="图表结果">
      <article class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-3.5">
        <h2 class="mb-2 text-ztx-section-title font-semibold">趋势分析</h2>
        <ZEmptyState
          kind="empty"
          title="暂无趋势图表"
          description="配置真实数据集和图表定义后，将在此展示趋势。"
        />
      </article>
      <article class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-3.5">
        <h2 class="mb-2 text-ztx-section-title font-semibold">结构分析</h2>
        <ZEmptyState
          kind="empty"
          title="暂无结构图表"
          description="当前没有可读取的分类指标或分布数据。"
        />
      </article>
    </section>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-3.5" aria-label="报表结果">
      <div class="mb-2 flex items-center justify-between gap-3">
        <h2 class="m-0 text-ztx-section-title font-semibold">结果明细</h2>
        <span class="text-ztx-caption text-ztx-muted">数据集未配置</span>
      </div>
      <ZEmptyState
        kind="empty"
        title="暂无结果字段"
        description="配置报表数据集与结果列后，明细表格将在此显示。"
      />
    </section>
  </section>
</template>
