<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectViewport,
} from 'reka-ui'
import { ChevronDown } from 'lucide-vue-next'

export type ZSelectOption = { value: string; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{
  id?: string
  name?: string
  options: ZSelectOption[]
  placeholder?: string
  required?: boolean
  disabled?: boolean
  invalid?: boolean
  ariaLabel?: string
  ariaDescribedby?: string
  triggerClass?: string
}>(), {
  placeholder: '请选择',
  required: false,
  disabled: false,
  invalid: false,
})
defineOptions({ inheritAttrs: false })
const emit = defineEmits<{
  keydown: [event: KeyboardEvent]
}>()
const model = defineModel<string>({ default: '' })
const hasEmptyOption = computed(() => props.options.some(option => option.value === ''))
const emptyOptionValue = computed(() => {
  let value = '__ztx_internal_empty_option__'
  while (props.options.some(option => option.value === value)) value += '_'
  return value
})
const selectModel = computed({
  get: () => model.value === '' && hasEmptyOption.value ? emptyOptionValue.value : model.value,
  set: (value: string) => {
    model.value = value === emptyOptionValue.value ? '' : value
  },
})
const selectedLabel = computed(() =>
  props.options.find(option => option.value === model.value)?.label ?? props.placeholder,
)
const triggerElement = ref<HTMLButtonElement | null>(null)
const triggerStyle = computed(() => {
  const classes = props.triggerClass?.split(' ') ?? []
  return classes.includes('w-full') || classes.includes('!w-full')
    ? { width: '100%' }
    : undefined
})
function handleContentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    // Escape 关闭 Popover 后，焦点必须回到真实的 SelectTrigger。
    void nextTick(() => triggerElement.value?.focus())
    return
  }
  if (event.key !== 'Home' && event.key !== 'End') return
  const content = event.currentTarget as HTMLElement
  const options = [...content.querySelectorAll<HTMLElement>('[role="option"]:not([data-disabled])')]
  const target = event.key === 'Home' ? options[0] : options.at(-1)
  if (!target) return
  event.preventDefault()
  event.stopPropagation()
  target.focus()
}
</script>

<template>
  <SelectRoot v-model="selectModel" :name="hasEmptyOption ? undefined : name" :disabled="disabled" :required="required" :loop="true">
    <SelectTrigger
      ref="triggerElement"
      v-bind="$attrs"
      type="button"
      :id="id"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :aria-describedby="ariaDescribedby || undefined"
      :aria-required="required || undefined"
      :style="triggerStyle"
      @keydown="emit('keydown', $event)"
      :class="[
        'inline-flex h-ztx-control min-w-0 items-center justify-between gap-2 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-colors hover:bg-ztx-surface-soft focus:border-ztx-primary focus:ring-2 focus:ring-ztx-primary/15 focus-visible:outline-none active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:opacity-[var(--ztx-disabled-opacity)]',
        invalid ? 'border-ztx-danger focus:border-ztx-danger focus:ring-ztx-danger/15' : 'border-ztx-border-strong',
        triggerClass,
      ]"
    >
      <span class="min-w-0 truncate text-left" :class="{ 'text-ztx-muted': !model }">{{ selectedLabel }}</span>
      <ChevronDown :size="14" class="shrink-0 text-ztx-muted" aria-hidden="true" />
    </SelectTrigger>
    <input v-if="name && hasEmptyOption" type="hidden" :name="name" :value="model" :disabled="disabled">
    <SelectPortal :force-mount="true">
      <SelectContent
        :force-mount="true"
        position="popper"
        side="bottom"
        align="start"
        :side-offset="4"
        @keydown="handleContentKeydown"
        class="z-[var(--ztx-layer-popover)] min-w-[var(--reka-select-trigger-width)] max-h-[var(--reka-select-content-available-height)] overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-body text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none data-[state=closed]:hidden"
      >
        <SelectViewport>
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value === '' ? emptyOptionValue : option.value"
            :disabled="option.disabled"
            class="flex min-h-8 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left outline-none transition-colors data-[highlighted]:bg-ztx-surface-warm data-[state=checked]:bg-ztx-accent-soft data-[state=checked]:font-semibold data-[state=checked]:text-ztx-primary-strong data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
