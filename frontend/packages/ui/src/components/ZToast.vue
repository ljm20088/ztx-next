<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  title: string
  description?: string
  tone?: 'info' | 'success' | 'warning' | 'danger'
  duration?: number
  closable?: boolean
}>(), {
  tone: 'info',
  duration: 4500,
  closable: true,
})
const open = defineModel<boolean>({ default: true })
let dismissTimer: ReturnType<typeof setTimeout> | undefined

function clearDismissTimer() {
  if (dismissTimer) clearTimeout(dismissTimer)
  dismissTimer = undefined
}
watch(() => [open.value, props.duration] as const, ([visible, duration]) => {
  clearDismissTimer()
  if (visible && duration > 0) dismissTimer = setTimeout(() => { open.value = false }, duration)
}, { immediate: true })
onBeforeUnmount(clearDismissTimer)

function close() {
  clearDismissTimer()
  open.value = false
}
</script>

<template>
  <section
    v-if="open"
    class="ztx-toast pointer-events-auto flex w-full items-start gap-3 rounded-ztx-md border bg-ztx-surface p-3.5 text-ztx-text shadow-ztx-dialog"
    :class="{
      'border-ztx-border': tone === 'info',
      'border-ztx-success/30': tone === 'success',
      'border-ztx-warning/30': tone === 'warning',
      'border-ztx-danger/30': tone === 'danger',
    }"
    :role="tone === 'danger' || tone === 'warning' ? 'alert' : 'status'"
    :aria-live="tone === 'danger' || tone === 'warning' ? 'assertive' : 'polite'"
    aria-atomic="true"
    data-ztx-overlay
  >
    <span
      class="mt-0.5 shrink-0"
      :class="{
        'text-ztx-primary': tone === 'info',
        'text-ztx-success': tone === 'success',
        'text-ztx-warning': tone === 'warning',
        'text-ztx-danger': tone === 'danger',
      }"
      aria-hidden="true"
    >
      <Info v-if="tone === 'info'" :size="18" />
      <CheckCircle2 v-else-if="tone === 'success'" :size="18" />
      <AlertTriangle v-else-if="tone === 'warning'" :size="18" />
      <XCircle v-else :size="18" />
    </span>
    <div class="min-w-0 flex-1">
      <h3 class="text-ztx-body font-semibold leading-ztx-body">{{ title }}</h3>
      <p v-if="description" class="mt-1 break-words text-ztx-caption leading-relaxed text-ztx-text-secondary">{{ description }}</p>
      <div v-if="$slots.details" class="mt-2"><slot name="details" /></div>
      <div v-if="$slots.actions" class="mt-2"><slot name="actions" /></div>
    </div>
    <button
      v-if="closable"
      type="button"
      aria-label="关闭通知"
      class="inline-grid h-ztx-control-sm w-ztx-control-sm shrink-0 place-items-center rounded-ztx-sm text-ztx-muted transition-colors hover:bg-ztx-surface-soft hover:text-ztx-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 active:bg-ztx-surface-warm"
      @click="close"
    >
      <X :size="14" aria-hidden="true" />
    </button>
  </section>
</template>
