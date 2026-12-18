<script setup lang="ts">
import { computed } from 'vue'
import ZBadge from './ZBadge.vue'

const props = defineProps<{
  status: string
  label?: string
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
}>()

const inferredTone = computed(() => {
  if (props.tone) return props.tone
  switch (props.status.trim().toLowerCase().replace(/[ -]/g, '_')) {
    case 'active':
    case 'approved':
    case 'completed':
    case 'success':
    case 'received':
    case 'paid':
      return 'success'
    case 'pending':
    case 'provisioning':
    case 'warning':
    case 'in_progress':
    case 'processing':
      return 'warning'
    case 'cancelled':
    case 'canceled':
    case 'rejected':
    case 'failed':
    case 'error':
    case 'overdue':
      return 'danger'
    case 'submitted':
    case 'confirmed':
    case 'info':
      return 'info'
    case 'closed':
      return 'neutral'
    default:
      return 'neutral'
  }
})
</script>

<template>
  <ZBadge :tone="inferredTone" dot>
    {{ label ?? status }}
  </ZBadge>
</template>
