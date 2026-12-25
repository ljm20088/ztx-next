<script setup lang="ts">
import { X } from 'lucide-vue-next'

defineProps<{ label: string }>()

const emit = defineEmits<{
  click: [event: MouseEvent]
}>()
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    class="ztx-control-clear pointer-events-none absolute end-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-ztx-sm text-ztx-muted opacity-0 transition-[opacity,background-color,color] group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/25"
    @mousedown.prevent
    @click="emit('click', $event)"
  >
    <X :size="14" aria-hidden="true" />
  </button>
</template>

<style scoped>
@media (pointer: coarse) {
  .ztx-control-clear {
    min-width: 40px;
    min-height: 40px;
    opacity: 1;
    pointer-events: auto;
  }
}
</style>
