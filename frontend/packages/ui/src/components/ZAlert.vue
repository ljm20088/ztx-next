<script setup lang="ts">
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-vue-next'

withDefaults(defineProps<{
  tone?: 'info' | 'success' | 'warning' | 'error'
  role?: 'status' | 'alert'
}>(), {
  tone: 'info',
  role: 'status',
})
</script>

<template>
  <div
    class="ztx-alert rounded-ztx-sm border px-2.5 py-2 text-ztx-caption leading-relaxed"
    :class="{
      'is-info border-ztx-border bg-ztx-surface-soft text-ztx-text-secondary': tone === 'info',
      'is-success border-ztx-success/30 bg-ztx-success-soft text-ztx-success-text': tone === 'success',
      'is-warning border-ztx-warning/30 bg-ztx-warning-soft text-ztx-warning-text': tone === 'warning',
      'is-error border-ztx-danger/30 bg-ztx-danger-soft text-ztx-danger-text': tone === 'error',
    }"
    :role="role"
  >
    <span class="flex items-start gap-2">
      <AlertCircle v-if="tone === 'error'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <AlertTriangle v-else-if="tone === 'warning'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <CheckCircle2 v-else-if="tone === 'success'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <Info v-else :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 [overflow-wrap:anywhere]"><slot /></span>
    </span>
  </div>
</template>
