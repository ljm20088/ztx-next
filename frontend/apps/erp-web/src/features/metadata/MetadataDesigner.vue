<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ZAlert, ZButton, ZEmptyState } from '@ztx/ui'
import { formatApiError, requestJson } from '../../shared/api'
import { useRouter } from 'vue-router'

type MetadataDefinition = {
  name?: string
  label?: string
  doctype?: string
  version?: number
  fields?: unknown[]
}
type MetadataResponse = {
  valid: boolean
  metadata: MetadataDefinition
  version?: number
}
type DoctypeSummary = {
  name: string
  label: string
  version: number | null
  fieldCount: number | null
}

const router = useRouter()
// 这些候选项对应仓库中实际存在的 JSON Metadata 资源；只有 API 确认可读取的定义才会显示。
const candidates = [
  { name: 'purchase_order', label: '采购订单' },
  { name: 'supplier', label: '供应商' },
  { name: 'item', label: '物料' },
  { name: 'work_order', label: '生产工单' },
  { name: 'maintenance_request', label: '维修申请' },
]
const doctypes = ref<DoctypeSummary[]>([])
const loading = ref(true)
const error = ref('')
const warning = ref('')

async function load() {
  loading.value = true
  error.value = ''
  warning.value = ''
  try {
    const results = await Promise.allSettled(candidates.map(async candidate => {
      const response = await requestJson<MetadataResponse>(
        '/api/v1/metadata/' + encodeURIComponent(candidate.name),
        { cache: 'no-store' },
      )
      if (!response.valid || !response.metadata) return null
      return {
        name: response.metadata.name ?? candidate.name,
        label: response.metadata.label ?? candidate.label,
        version: response.version ?? response.metadata.version ?? null,
        fieldCount: Array.isArray(response.metadata.fields) ? response.metadata.fields.length : null,
      }
    }))
    const available = results.flatMap(result =>
      result.status === 'fulfilled' && result.value ? [result.value] : [],
    )
    const failedCount = results.filter(result => result.status === 'rejected').length
    doctypes.value = available
    if (available.length === 0 && failedCount > 0) {
      error.value = '无法读取当前环境的元数据定义，请检查连接后重试。'
    } else if (failedCount > 0) {
      warning.value = '部分元数据暂时无法读取；下方仅展示成功返回的定义。'
    }
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    loading.value = false
  }
}

function openList(name: string) {
  void router.push('/developer/lists/' + encodeURIComponent(name))
}

onMounted(() => { void load() })
</script>

<template>
  <section class="mx-auto flex w-full max-w-[1180px] flex-col gap-3 text-ztx-text">
    <header>
      <h1 class="m-0 text-ztx-page-title">DocType 元数据设计器</h1>
      <p class="mt-1 text-ztx-caption text-ztx-muted">查看当前环境可读取的 JSON Metadata，并打开对应的动态列表与单据表单</p>
    </header>

    <ZAlert tone="info">
      当前原型已支持 JSON Metadata 驱动的列表、表单和父子表单据保存。元数据创建、修改、发布 API 尚未实现，因此本页面暂时为只读入口，不会模拟保存成功。
    </ZAlert>
    <ZAlert v-if="warning" tone="warning">{{ warning }}</ZAlert>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
      <h2 class="mb-3 text-ztx-section-title font-semibold">当前可读取的 DocType</h2>
      <ZEmptyState
        v-if="loading"
        kind="loading"
        title="正在读取元数据"
        description="正在向当前环境查询已接入的定义。"
      />
      <ZEmptyState
        v-else-if="error"
        kind="error"
        title="元数据读取失败"
        :description="error"
      >
        <template #action>
          <ZButton variant="secondary" @click="load">重试</ZButton>
        </template>
      </ZEmptyState>
      <ZEmptyState
        v-else-if="doctypes.length === 0"
        kind="empty"
        title="当前没有可读取的 DocType"
        description="当前环境尚未返回可用的 JSON Metadata 定义。"
      />
      <div v-else class="grid grid-cols-2 gap-2.5 max-[760px]:grid-cols-1">
        <ZButton
          v-for="doctype in doctypes"
          :key="doctype.name"
          variant="secondary"
          button-class="min-h-14 w-full justify-between gap-3"
          @click="openList(doctype.name)"
        >
          <span class="font-semibold">{{ doctype.label }}</span>
          <span class="shrink-0 text-ztx-caption font-normal text-ztx-muted">
            <template v-if="doctype.version !== null">v{{ doctype.version }}</template>
            <template v-if="doctype.fieldCount !== null">{{ doctype.version !== null ? ' · ' : '' }}{{ doctype.fieldCount }} 个字段</template>
          </span>
        </ZButton>
      </div>
    </section>
  </section>
</template>
