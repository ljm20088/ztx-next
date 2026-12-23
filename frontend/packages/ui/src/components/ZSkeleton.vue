<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  width?: string | number
  height?: string | number
  shape?: 'line' | 'block' | 'circle'
  animated?: boolean
}>(), {
  width: '100%',
  height: '12px',
  shape: 'line',
  animated: true,
})

function cssSize(value: string | number) {
  return typeof value === 'number' ? value + 'px' : value
}

const style = computed(() => {
  const size = {
    width: cssSize(props.width),
    height: cssSize(props.height),
  }
  if (props.shape === 'circle') size.width = size.height
  return size
})
</script>

<template>
  <span
    aria-hidden="true"
    class="ztx-skeleton inline-block shrink-0 bg-ztx-border"
    :class="[
      shape === 'line' ? 'rounded-full' : '',
      shape === 'block' ? 'rounded-ztx-sm' : '',
      shape === 'circle' ? 'rounded-full' : '',
      animated ? 'animate-pulse' : '',
    ]"
    :style="style"
  />
</template>
