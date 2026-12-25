<script setup lang="ts">
import { Command } from 'lucide-vue-next'

withDefaults(defineProps<{ size?: 'sm' | 'lg' }>(), { size: 'sm' })
</script>

<template>
  <div
    aria-hidden="true"
    class="grid shrink-0 place-items-center rounded-ztx-md bg-ztx-primary text-ztx-on-primary"
    :class="size === 'sm' ? 'size-ztx-brand-mark-sm' : 'size-ztx-brand-mark-lg'"
  >
    <Command :size="size === 'sm' ? 18 : 22" :stroke-width="2.2" />
  </div>
</template>
