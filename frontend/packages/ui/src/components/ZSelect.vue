<script setup lang="ts">
import { computed, ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ChevronDown } from 'lucide-vue-next'

export type ZSelectOption = { value: string; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{
  options: ZSelectOption[]
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
  triggerClass?: string
}>(), {
  placeholder: '请选择',
  disabled: false,
  ariaLabel: '选择',
})
const model = defineModel<string>({ default: '' })
const open = ref(false)
const selectedLabel = computed(() =>
  props.options.find(option => option.value === model.value)?.label ?? props.placeholder,
)
function choose(option: ZSelectOption) {
  if (option.disabled) return
  model.value = option.value
  open.value = false
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        :aria-label="ariaLabel"
        aria-haspopup="listbox"
        :aria-expanded="open"
        :disabled="disabled"
        :class="['inline-flex h-ztx-control min-w-0 items-center justify-between gap-2 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-colors hover:bg-ztx-surface-soft focus:border-ztx-primary focus:ring-2 focus:ring-ztx-primary/15 focus-visible:outline-none active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:opacity-50', triggerClass]"
      >
        <span class="min-w-0 truncate text-left">{{ selectedLabel }}</span>
        <ChevronDown :size="14" class="shrink-0 text-ztx-muted" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :align="'start'"
        side="bottom"
        :side-offset="4"
        role="listbox"
        :aria-label="ariaLabel"
        class="z-[var(--ztx-layer-popover)] max-h-64 min-w-[var(--reka-popover-trigger-width)] overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-body text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          role="option"
          :aria-selected="model === option.value"
          :disabled="option.disabled"
          class="flex min-h-8 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-ztx-surface-warm focus-visible:bg-ztx-surface-warm focus-visible:outline-none active:bg-ztx-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
          :class="{ 'bg-ztx-accent-soft font-semibold text-ztx-primary-strong': model === option.value }"
          @click="choose(option)"
        >
          {{ option.label }}
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
