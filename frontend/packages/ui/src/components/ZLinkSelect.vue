<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export type ZLinkOption = { id: string; label: string; description?: string }

const props = withDefaults(defineProps<{
  modelValue?: string
  displayValue?: string
  options?: ZLinkOption[]
  loading?: boolean
  disabled?: boolean
  invalid?: boolean
  placeholder?: string
}>(), {
  modelValue: '',
  displayValue: '',
  options: () => [],
  loading: false,
  disabled: false,
  invalid: false,
  placeholder: '搜索并选择',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  search: [query: string]
  select: [option: ZLinkOption]
}>()

defineOptions({ inheritAttrs: false })
const query = ref(props.displayValue)
const open = ref(false)
const activeIndex = ref(-1)
const inputElement = ref<HTMLInputElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})
const listId = 'ztx-link-options-' + Math.random().toString(36).slice(2)

watch(() => props.displayValue, value => {
  if (!open.value) query.value = value || ''
})
watch(() => props.modelValue, value => {
  if (!value && !open.value) query.value = ''
})

const activeOption = computed(() => props.options[activeIndex.value])
function updatePopoverPosition() {
  const input = inputElement.value
  if (!input || !open.value) return
  const rect = input.getBoundingClientRect()
  const width = Math.min(rect.width, window.innerWidth - 16)
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const placeAbove = below < 180 && above > below
  const maxHeight = Math.max(120, Math.min(224, placeAbove ? above : below))
  popoverStyle.value = {
    position: 'fixed',
    left: left + 'px',
    width: width + 'px',
    top: placeAbove ? Math.max(8, rect.top - maxHeight - 4) + 'px' : rect.bottom + 4 + 'px',
    maxHeight: maxHeight + 'px',
  }
}
watch(open, async value => {
  if (value) {
    await nextTick()
    updatePopoverPosition()
  }
})
function onViewportChange() { updatePopoverPosition() }
onMounted(() => {
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  query.value = value
  open.value = true
  activeIndex.value = -1
  if (props.modelValue) emit('update:modelValue', '')
  emit('search', value)
}

function onFocus() {
  if (props.disabled) return
  open.value = true
  emit('search', query.value)
}

function choose(option: ZLinkOption) {
  query.value = option.label
  open.value = false
  activeIndex.value = -1
  emit('update:modelValue', option.id)
  emit('select', option)
}

function clear() {
  query.value = ''
  open.value = false
  emit('update:modelValue', '')
  emit('search', '')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' && open.value) {
    event.preventDefault()
    activeIndex.value = Math.min(activeIndex.value + 1, props.options.length - 1)
  } else if (event.key === 'ArrowUp' && open.value) {
    event.preventDefault()
    activeIndex.value = Math.max(activeIndex.value - 1, 0)
  } else if (event.key === 'Enter' && open.value && activeOption.value) {
    event.preventDefault()
    choose(activeOption.value)
  } else if (event.key === 'Escape' && open.value) {
    // Given 关联候选列表嵌套在筛选 Popover 中，When 用户按 Escape，Then 先关闭最内层列表，不关闭父级浮层。
    event.preventDefault()
    event.stopPropagation()
    open.value = false
    activeIndex.value = -1
  }
}
</script>

<template>
  <div class="relative min-w-0">
    <input
      v-bind="$attrs"
      ref="inputElement"
      :value="query"
      type="text"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open"
      :aria-controls="listId"
      :aria-activedescendant="activeIndex >= 0 ? listId + '-' + activeIndex : undefined"
      :aria-invalid="invalid || undefined"
      :disabled="disabled"
      :placeholder="placeholder"
      class="ztx-link-select-input h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-[border-color,box-shadow] focus:border-ztx-primary focus:ring-2 focus:ring-ztx-primary/15 focus:outline-none focus-visible:outline-none disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
      :class="invalid ? 'border-ztx-danger focus:border-ztx-danger focus:ring-ztx-danger/15' : 'border-ztx-border-strong'"
      @input="onInput"
      @focus="onFocus"
      @blur="open = false"
      @keydown="onKeydown"
    >
    <button
      v-if="modelValue || query"
      type="button"
      class="absolute right-2 top-1/2 inline-grid h-ztx-control-sm w-ztx-control-sm -translate-y-1/2 place-items-center rounded-ztx-sm text-ztx-muted transition-colors hover:bg-ztx-surface-soft hover:text-ztx-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 active:bg-ztx-accent-soft disabled:text-ztx-disabled-icon disabled:opacity-100"
      aria-label="清除关联"
      :disabled="disabled"
      @mousedown.prevent
      @click="clear"
    >×</button>
    <Teleport to="body">
    <div
      v-if="open"
      :id="listId"
      :style="popoverStyle"
      class="z-[var(--ztx-layer-popover)] overflow-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 shadow-[var(--ztx-shadow-popover)]"
      role="listbox"
      data-ztx-overlay
      aria-label="关联选项"
    >
      <p v-if="loading" class="px-3 py-2 text-ztx-caption text-ztx-muted" role="status">正在搜索…</p>
      <p v-else-if="options.length === 0" class="px-3 py-2 text-ztx-caption text-ztx-muted">没有匹配的记录</p>
      <button
        v-for="(option, index) in options"
        :id="listId + '-' + index"
        :key="option.id"
        type="button"
        class="flex w-full flex-col rounded-ztx-sm px-3 py-2 text-left transition-colors hover:bg-ztx-surface-warm focus-visible:bg-ztx-surface-warm focus-visible:outline-none active:bg-ztx-accent-soft disabled:text-ztx-disabled-icon disabled:opacity-100"
        :class="{ 'bg-ztx-surface-warm': index === activeIndex }"
        role="option"
        :aria-selected="index === activeIndex"
        @mousedown.prevent
        @click="choose(option)"
      >
        <span class="text-ztx-body text-ztx-text">{{ option.label }}</span>
        <span v-if="option.description" class="text-ztx-caption text-ztx-muted">{{ option.description }}</span>
      </button>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.ztx-link-select-input:focus:not([aria-invalid="true"]),
.ztx-link-select-input:focus-visible:not([aria-invalid="true"]) {
  outline: none !important;
  border-color: var(--ztx-primary) !important;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-primary) 15%, transparent) !important;
}

.ztx-link-select-input[aria-invalid="true"]:focus,
.ztx-link-select-input[aria-invalid="true"]:focus-visible {
  outline: none !important;
  border-color: var(--ztx-danger) !important;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-danger) 18%, transparent) !important;
}
</style>
