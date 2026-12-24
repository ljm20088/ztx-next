<script setup lang="ts">
import { AlertCircle } from 'lucide-vue-next'

withDefaults(defineProps<{
  label: string
  fieldId?: string
  required?: boolean
  hint?: string
  error?: string
  orientation?: 'vertical' | 'horizontal'
  labelAlign?: 'left' | 'right'
  labelWidth?: string
}>(), {
  required: false,
  orientation: 'horizontal',
  labelAlign: 'right',
})
</script>

<template>
  <div class="ztx-form-field flex min-w-0 gap-1.5" :class="orientation === 'horizontal'
    ? labelAlign === 'left'
      ? 'flex-col min-[761px]:flex-row min-[761px]:items-center min-[761px]:gap-2'
      : 'flex-col min-[761px]:flex-row min-[761px]:items-center min-[761px]:gap-3'
    : 'flex-col'">
    <label
      class="ztx-form-field__label flex items-center gap-1 text-ztx-body font-semibold text-ztx-text-secondary"
      :class="orientation === 'horizontal'
        ? labelAlign === 'left'
          ? labelWidth
            ? 'min-[761px]:w-[var(--ztx-form-label-width)] min-[761px]:shrink-0 min-[761px]:justify-start min-[761px]:text-left'
            : 'min-[761px]:w-auto min-[761px]:shrink-0 min-[761px]:justify-start min-[761px]:text-left'
          : 'min-[761px]:w-28 min-[761px]:shrink-0 min-[761px]:justify-end min-[761px]:text-right'
        : 'justify-start text-left'"
      :style="labelWidth ? { '--ztx-form-label-width': labelWidth } : undefined"
      :for="fieldId"
    >
      <span>{{ label }}</span>
      <span v-if="required" class="ztx-form-field__required text-ztx-danger before:content-['*']" aria-hidden="true"></span>
    </label>
    <div class="min-w-0 flex-1">
      <slot />
      <small v-if="hint" class="ztx-form-field__hint mt-1 block text-ztx-caption text-ztx-muted">{{ hint }}</small>
      <small v-if="error" :id="fieldId ? fieldId + '-error' : undefined" class="ztx-form-field__error mt-1 flex items-start gap-1.5 text-ztx-caption text-ztx-danger" role="alert">
        <AlertCircle :size="14" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ error }}</span>
      </small>
    </div>
  </div>
</template>
