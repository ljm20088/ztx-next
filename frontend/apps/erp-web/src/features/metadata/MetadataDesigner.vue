<script setup lang="ts">
import { useRouter } from 'vue-router'
import { ZAlert, ZButton } from '@ztx/ui'

const router = useRouter()
const doctypes = [
  { name: 'purchase_order', label: '采购订单' },
  { name: 'supplier', label: '供应商' },
  { name: 'item', label: '物料' },
  { name: 'work_order', label: '生产工单' },
  { name: 'maintenance_request', label: '维修申请' },
]

function openList(name: string) {
  void router.push('/developer/lists/' + encodeURIComponent(name))
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-[1180px] flex-col gap-3 text-ztx-text">
    <header>
      <h1 class="m-0 text-ztx-page-title">DocType 元数据设计器</h1>
      <p class="mt-1 text-ztx-caption text-ztx-muted">查看当前已加载的元数据定义，并打开对应的动态列表与单据表单</p>
    </header>

    <ZAlert tone="info">
      当前原型已支持 JSON Metadata 驱动的列表、表单和父子表单据保存。元数据创建、修改、发布 API 尚未实现，因此本页面暂时为只读入口，不会模拟保存成功。
    </ZAlert>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
      <h2 class="mb-3 text-ztx-section-title font-semibold">已接入的 DocType</h2>
      <div class="flex flex-wrap gap-2">
        <ZButton
          v-for="doctype in doctypes"
          :key="doctype.name"
          variant="secondary"
          @click="openList(doctype.name)"
        >
          {{ doctype.label }}
        </ZButton>
      </div>
    </section>
  </section>
</template>
