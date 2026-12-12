<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  SelectContent, SelectIcon, SelectItem, SelectItemText, SelectPortal,
  SelectRoot, SelectTrigger, SelectViewport,
} from 'reka-ui'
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
const model = ref(props.modelValue)
watch(() => props.modelValue, value => { model.value = value })
watch(model, value => emit('update:modelValue', value))
const selectedLabel = computed(() => props.options.find(option => option.value === model.value)?.label ?? props.placeholder)
</script>

<template>
  <SelectRoot v-model="model" :disabled="disabled">
    <SelectTrigger
      :aria-label="ariaLabel"
      :class="['inline-flex h-ztx-control min-w-0 items-center justify-between gap-2 rounded-ztx-sm border border-ztx-border-strong bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-colors hover:bg-ztx-surface-soft focus:border-ztx-primary focus:ring-2 focus:ring-ztx-primary/15 disabled:cursor-not-allowed disabled:opacity-50', triggerClass]"
    >
      <span class="min-w-0 truncate text-left">{{ selectedLabel }}</span>
      <SelectIcon><ChevronDown :size="14" class="shrink-0 text-ztx-muted" /></SelectIcon>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="4"
        class="z-[100] max-h-64 min-w-[var(--reka-select-trigger-width)] overflow-hidden rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-body text-ztx-text shadow-[var(--ztx-shadow-popover)]"
      >
        <SelectViewport>
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            :disabled="option.disabled"
            class="relative flex cursor-default select-none items-center rounded-ztx-sm px-2.5 py-2 outline-none data-[highlighted]:bg-ztx-surface-warm data-[disabled]:opacity-40"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
