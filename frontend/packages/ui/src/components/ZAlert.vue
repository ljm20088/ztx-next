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
      'is-success border-ztx-border bg-ztx-surface-soft text-ztx-success': tone === 'success',
      'is-warning border-ztx-warning bg-ztx-surface-warm text-ztx-warning': tone === 'warning',
      'is-error border-ztx-danger bg-ztx-surface-warm text-ztx-danger': tone === 'error',
    }"
    :role="role"
  >
    <span class="flex items-start gap-2">
      <AlertCircle v-if="tone === 'error'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <AlertTriangle v-else-if="tone === 'warning'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <CheckCircle2 v-else-if="tone === 'success'" :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <Info v-else :size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 break-words [overflow-wrap:anywhere]"><slot /></span>
    </span>
  </div>
</template>
