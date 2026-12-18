<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { X } from 'lucide-vue-next'

withDefaults(defineProps<{
  title: string
  description?: string
  size?: 'sm' | 'md' | 'lg'
  closeable?: boolean
}>(), {
  size: 'md',
  closeable: true,
})
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay data-ztx-overlay class="fixed inset-0 z-[var(--ztx-layer-dialog)] bg-black/35 backdrop-blur-[1px]" />
      <DialogContent
        data-ztx-overlay
        :class="[
          'fixed left-1/2 top-1/2 z-[var(--ztx-layer-dialog)] flex max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-ztx-lg border border-ztx-border bg-ztx-surface text-ztx-text shadow-ztx-dialog outline-none',
          size === 'sm' ? 'w-[min(28rem,calc(100vw-2rem))]' : '',
          size === 'md' ? 'w-[min(38rem,calc(100vw-2rem))]' : '',
          size === 'lg' ? 'w-[min(56rem,calc(100vw-2rem))]' : '',
        ]"
      >
        <header class="flex shrink-0 items-start justify-between gap-4 border-b border-ztx-border px-4 py-3.5" :class="{ 'border-b-0': !$slots.default }">
          <div class="min-w-0">
            <DialogTitle class="text-ztx-section-title font-semibold leading-ztx-section-title">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="mt-1 text-ztx-body leading-[1.5] text-ztx-muted">
              {{ description }}
            </DialogDescription>
          </div>
          <DialogClose v-if="closeable" as-child>
            <button
              type="button"
              aria-label="关闭对话框"
              class="inline-grid h-ztx-icon-button w-ztx-icon-button shrink-0 place-items-center rounded-ztx-sm text-ztx-muted transition-colors hover:bg-ztx-surface-warm hover:text-ztx-text ztx-focus-ring active:bg-ztx-surface-soft"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </DialogClose>
        </header>
        <div v-if="$slots.default" class="ztx-dialog-body min-h-0 flex-1 overflow-auto p-4">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ztx-border bg-ztx-surface-soft/50 px-4 py-3">
          <slot name="footer" />
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
