<script setup lang="ts">
import { computed } from 'vue'
import { ZButton, ZDialog, ZToast, ZToastViewport } from '@ztx/ui'
import { dismissErrorNotice, useErrorFeedback } from '../shared/feedback'
import { dismissNotification, settleConfirmation, useOverlayState } from '../shared/overlays'

const overlays = useOverlayState()
const errorFeedback = useErrorFeedback()
const activeConfirmation = computed(() => overlays.confirmations[0] ?? null)
const confirmationOpen = computed({
  get: () => activeConfirmation.value !== null,
  set: value => {
    if (!value && activeConfirmation.value) settleConfirmation(activeConfirmation.value.id, false)
  },
})

function finishConfirmation(confirmed: boolean) {
  if (activeConfirmation.value) settleConfirmation(activeConfirmation.value.id, confirmed)
}

async function copyErrorReference() {
  const traceId = errorFeedback.notice?.traceId
  if (!traceId) return
  try {
    await navigator.clipboard.writeText(traceId)
  } catch (cause) {
    console.warn('复制错误编号失败', cause)
  }
}
</script>

<template>
  <ZDialog
    v-model:open="confirmationOpen"
    :title="activeConfirmation?.title ?? '确认操作'"
    :description="activeConfirmation?.description"
    size="sm"
  >
    <template #footer>
      <ZButton variant="secondary" size="lg" @click="finishConfirmation(false)">
        {{ activeConfirmation?.cancelLabel ?? '取消' }}
      </ZButton>
      <ZButton
        size="lg"
        :variant="activeConfirmation?.tone === 'danger' ? 'danger' : 'primary'"
        @click="finishConfirmation(true)"
      >
        {{ activeConfirmation?.confirmLabel ?? '确定' }}
      </ZButton>
    </template>
  </ZDialog>

  <ZToastViewport>
    <ZToast
      v-for="notice in overlays.notifications"
      :key="notice.id"
      :model-value="true"
      :title="notice.title"
      :description="notice.description"
      :tone="notice.tone"
      :duration="notice.duration"
      @update:model-value="dismissNotification(notice.id)"
    />
    <ZToast
      v-if="errorFeedback.notice"
      :model-value="true"
      :title="errorFeedback.notice.title"
      :description="errorFeedback.notice.message"
      tone="danger"
      :duration="0"
      @update:model-value="dismissErrorNotice"
    >
      <template #details>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-ztx-caption text-ztx-muted">
          <span v-if="errorFeedback.notice.code">错误码：{{ errorFeedback.notice.code }}</span>
          <span v-if="errorFeedback.notice.status">HTTP {{ errorFeedback.notice.status }}</span>
          <span v-if="errorFeedback.notice.retryable">此操作可稍后重试</span>
        </div>
      </template>
      <template #actions>
        <button
          v-if="errorFeedback.notice.traceId"
          type="button"
          class="break-all text-left text-ztx-caption font-medium text-ztx-primary-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
          @click="copyErrorReference"
        >
          复制错误编号：{{ errorFeedback.notice.traceId }}
        </button>
      </template>
    </ZToast>
  </ZToastViewport>
</template>
