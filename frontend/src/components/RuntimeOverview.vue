<script setup lang="ts">
defineProps<{
  metadataOk: boolean
  metadataState: string
}>()
</script>

<template>
  <div class="welcome mt-[26px] flex items-center justify-between gap-5">
    <div>
      <div class="eyebrow text-[10px] font-semibold tracking-[1.1px] text-[var(--ztx-text-accent-muted)]">PURCHASE MANAGEMENT</div>
      <h1 class="my-[7px] text-[22px] font-semibold">采购订单端到端原型</h1>
      <p class="m-0 text-[13px] text-[var(--ztx-text-secondary)]">以真实业务链路验证 ZTX 元数据、Server Runtime 与 UI Runtime。</p>
    </div>
    <div class="metadata-status flex items-center gap-2 text-[12px] text-[var(--ztx-warning)]" :class="{ 'ready text-[var(--ztx-success)]': metadataOk }">
      <span class="status-dot inline-block size-[7px] rounded-full bg-[var(--ztx-warning)]" :class="{ '!bg-[var(--ztx-success)]': metadataOk }"></span>
      {{ metadataState }}
    </div>
  </div>
  <section class="runtime-card mt-6 max-w-[720px] rounded-[7px] border border-[var(--ztx-border)] bg-[var(--ztx-surface)] px-[19px] py-[17px]">
    <div class="card-heading mb-[14px] flex items-center justify-between">
      <div>
        <span class="section-kicker text-[10px] font-semibold tracking-[1.1px] text-[var(--ztx-text-accent-muted)]">RUNTIME STATUS</span>
        <h2 class="my-1 text-[15px] font-semibold">原型运行状态</h2>
      </div>
      <span class="version-tag rounded bg-[var(--ztx-surface-soft)] px-2 py-1 text-[11px] text-[var(--ztx-muted)]">V0.1 · S0</span>
    </div>
    <div class="runtime-row flex justify-between border-t border-[var(--ztx-border)] py-[10px] text-[12px] text-[var(--ztx-text-secondary)]"><span>采购订单元数据</span><strong class="font-medium text-[var(--ztx-text)]">{{ metadataOk ? '已加载并验证' : metadataState }}</strong></div>
    <div class="runtime-row flex justify-between border-t border-[var(--ztx-border)] py-[10px] text-[12px] text-[var(--ztx-text-secondary)]"><span>工作区</span><strong class="font-medium text-[var(--ztx-text)]">Vue 3 · TypeScript</strong></div>
    <div class="runtime-row flex justify-between border-t border-[var(--ztx-border)] py-[10px] text-[12px] text-[var(--ztx-text-secondary)]"><span>服务端</span><strong class="font-medium text-[var(--ztx-text)]">Kotlin · Vert.x 5.2.3</strong></div>
    <div class="runtime-row flex justify-between border-t border-[var(--ztx-border)] py-[10px] text-[12px] text-[var(--ztx-text-secondary)]"><span>数据库</span><strong class="font-medium text-[var(--ztx-text)]">PostgreSQL 18.6</strong></div>
  </section>
</template>
