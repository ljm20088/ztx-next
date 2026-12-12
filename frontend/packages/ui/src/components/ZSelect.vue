<script setup lang="ts">
import { computed, ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ChevronDown } from 'lucide-vue-next'

export type ZSelectOption = { value: string; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{
  modelValue?: string
  options: ZSelectOption[]
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
  triggerClass?: string
}>(), {
  modelValue: '',
  placeholder: '请选择',
  disabled: false,
  ariaLabel: '选择',
})
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const open = ref(false)
const selectedLabel = computed(() =>
  props.options.find(option => option.value === props.modelValue)?.label ?? props.placeholder,
)
function choose(option: ZSelectOption) {
  if (option.disabled) return
  emit('update:modelValue', option.value)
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
        :class="['inline-flex h-ztx-control min-w-0 items-center justify-between gap-2 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-colors hover:bg-ztx-surface-soft focus:border-ztx-primary focus:ring-2 focus:ring-ztx-primary/15 disabled:cursor-not-allowed disabled:opacity-50', triggerClass]"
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
        class="z-[100] max-h-64 min-w-[var(--reka-popover-trigger-width)] overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-body text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          role="option"
          :aria-selected="modelValue === option.value"
          :disabled="option.disabled"
          class="flex min-h-8 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left outline-none hover:bg-ztx-surface-warm focus:bg-ztx-surface-warm focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
          @click="choose(option)"
        >
          {{ option.label }}
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
