<script setup lang="ts">
import { ref } from 'vue'
import { ZButton, ZCheckbox, ZDatePicker, ZIconButton, ZInput, ZRadio, ZSelect } from '@ztx/ui'

const accepted = ref(false)
const enabled = ref(true)
const scope = ref('all')
const amount = ref('12.34')
const quantity = ref('1.234')
const weight = ref('1.234')
const disabledSelectValue = ref('locked')
const disabledOptions = [{ value: 'locked', label: '已锁定' }]
const keyboardSelectValue = ref('first')
const scrollSelectValue = ref('option-1')
const scrollOptions = Array.from({ length: 24 }, (_, index) => ({ value: 'option-' + (index + 1), label: '第 ' + (index + 1) + ' 项' }))
const keyboardDateValue = ref('2026-12-16')
const keyboardOptions = [
  { value: 'first', label: '第一项' },
  { value: 'second', label: '第二项' },
  { value: 'unavailable', label: '禁用项', disabled: true },
]
</script>

<template>
  <main class="mx-auto flex max-w-ztx-content-standard flex-col gap-6 p-6">
    <section aria-label="按钮焦点样式验收" class="flex gap-3">
      <button type="button" aria-label="原生按钮焦点兜底">原生按钮</button>
      <button type="button" aria-label="Tailwind 焦点按钮" class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary">Tailwind 焦点按钮</button>
      <ZButton aria-label="组件焦点按钮">组件焦点按钮</ZButton>
    </section>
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
    <section aria-labelledby="select-keyboard-heading" class="flex flex-col gap-3">
      <h2 id="select-keyboard-heading" class="text-ztx-title">选择器真实浏览器键盘验收</h2>
      <ZSelect v-model="keyboardSelectValue" :options="keyboardOptions" aria-label="键盘选择器" />
      <output data-testid="keyboard-select-value">{{ keyboardSelectValue }}</output>
      <ZButton aria-label="选择器之后的按钮">下一个控件</ZButton>
      <ZSelect v-model="scrollSelectValue" :options="scrollOptions" aria-label="长列表选择器" />
    </section>
    <section aria-labelledby="date-keyboard-heading" class="flex flex-col gap-3">
      <h2 id="date-keyboard-heading" class="text-ztx-title">日期选择器真实浏览器键盘验收</h2>
      <ZDatePicker v-model="keyboardDateValue" aria-label="键盘日期" />
      <output data-testid="keyboard-date-value">{{ keyboardDateValue }}</output>
    </section>
    <section aria-labelledby="disabled-heading" class="flex flex-col gap-3">
      <h2 id="disabled-heading" class="text-ztx-title">禁用控件主题验收</h2>
      <label class="flex flex-col gap-1 text-ztx-body">
        禁用输入框
        <ZInput model-value="不可编辑" disabled aria-label="禁用输入框" />
      </label>
      <ZSelect v-model="disabledSelectValue" :options="disabledOptions" disabled aria-label="禁用选择器" />
      <ZDatePicker model-value="2026-12-17" disabled aria-label="禁用日期" />
      <ZButton disabled aria-label="禁用主按钮">禁用主按钮</ZButton>
      <ZIconButton label="禁用图标按钮" disabled><span aria-hidden="true">×</span></ZIconButton>
    </section>
    <section aria-labelledby="browser-theme-heading" class="flex flex-col gap-3">
      <h2 id="browser-theme-heading" class="text-ztx-title">浏览器细节主题验收</h2>
      <p data-testid="selection-sample">选择这段文字以检查主题化文本选中颜色。</p>
      <div data-testid="theme-scroll-region" class="h-20 w-64 overflow-auto border border-ztx-border">
        <div class="h-60 w-[32rem] p-2">滚动条主题验收内容</div>
      </div>
    </section>
    <section aria-labelledby="number-heading" class="flex flex-col gap-3">
      <h2 id="number-heading" class="text-ztx-title">数字输入步进验收</h2>
      <label class="flex flex-col gap-1 text-ztx-body">
        金额（两位精度）
        <ZInput v-model="amount" type="number" step="0.01" aria-label="金额" />
      </label>
      <label class="flex flex-col gap-1 text-ztx-body">
        数量（不限制精度）
        <ZInput v-model="quantity" type="number" step="any" aria-label="数量" />
      </label>
      <label class="flex flex-col gap-1 text-ztx-body">
        重量（三位精度，显示步进）
        <ZInput v-model="weight" type="number" step="0.001" :show-stepper="true" aria-label="重量" />
      </label>
      <output data-testid="amount-value">{{ amount }}</output>
      <output data-testid="quantity-value">{{ quantity }}</output>
      <output data-testid="weight-value">{{ weight }}</output>
    </section>
  </main>
</template>
