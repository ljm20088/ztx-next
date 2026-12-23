<script setup lang="ts">
import { computed, type Component } from 'vue'

export type ZIconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const props = withDefaults(defineProps<{
  icon: Component
  size?: number | ZIconSize
  label?: string
}>(), {
  size: 'md',
  label: undefined,
})

const numericSize = computed(() => typeof props.size === 'number' ? props.size : undefined)
const tokenStyle = computed(() => typeof props.size === 'number'
  ? undefined
  : {
      width: `var(--ztx-icon-size-${props.size})`,
      height: `var(--ztx-icon-size-${props.size})`,
    },
)
</script>

<template>
  <component
    :is="icon"
    :size="numericSize"
    :style="tokenStyle"
    :stroke-width="1.8"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  />
</template>
