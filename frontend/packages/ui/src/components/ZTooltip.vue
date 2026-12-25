<script setup lang="ts">
import { TooltipArrow, TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui'
withDefaults(defineProps<{ text: string; disabled?: boolean }>(), { disabled: false })
</script>

<template>
  <TooltipProvider :delay-duration="350">
    <TooltipRoot :disabled="disabled">
      <TooltipTrigger as-child><slot /></TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          data-ztx-overlay
          class="z-[var(--ztx-layer-popover)] max-w-xs break-words rounded-ztx-sm border border-ztx-border-strong bg-ztx-tooltip px-2 py-1.5 text-ztx-caption leading-relaxed text-white shadow-ztx-tooltip"
          :side-offset="6"
        >
          {{ text }}
          <TooltipArrow class="fill-ztx-tooltip" />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
