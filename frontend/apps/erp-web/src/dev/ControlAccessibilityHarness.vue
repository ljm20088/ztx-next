<script setup lang="ts">
import { ref } from 'vue'
import { ZCheckbox, ZRadio } from '@ztx/ui'

const accepted = ref(false)
const enabled = ref(true)
const scope = ref('all')
</script>

<template>
  <main class="mx-auto flex max-w-ztx-content-standard flex-col gap-6 p-6">
    <section aria-labelledby="checkbox-heading" class="flex flex-col gap-3">
      <h1 id="checkbox-heading" class="text-ztx-title">复选框键盘验收</h1>
      <ZCheckbox v-model="accepted" aria-label="接受条款">接受条款</ZCheckbox>
      <ZCheckbox v-model="enabled" aria-label="禁用复选框" disabled>禁用复选框</ZCheckbox>
      <output data-testid="checkbox-value">{{ String(accepted) }}</output>
    </section>
    <section aria-labelledby="radio-heading" class="flex flex-col gap-3">
      <h2 id="radio-heading" class="text-ztx-title">单选组键盘验收</h2>
      <fieldset class="flex gap-4">
        <legend class="text-ztx-body">数据范围</legend>
        <ZRadio v-model="scope" name="scope" value="all" aria-label="全部">全部</ZRadio>
        <ZRadio v-model="scope" name="scope" value="mine" aria-label="仅看我的">仅看我的</ZRadio>
        <ZRadio v-model="scope" name="scope" value="disabled" aria-label="禁用选项" disabled>禁用选项</ZRadio>
      </fieldset>
      <output data-testid="radio-value">{{ scope }}</output>
    </section>
  </main>
</template>
