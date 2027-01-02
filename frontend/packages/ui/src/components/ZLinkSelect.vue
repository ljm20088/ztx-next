<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ZClearButton from './ZClearButton.vue'

export type ZLinkOption = { id: string; label: string; description?: string }

const props = withDefaults(defineProps<{
  modelValue?: string
  displayValue?: string
  options?: ZLinkOption[]
  loading?: boolean
  disabled?: boolean
  invalid?: boolean
  placeholder?: string
  identifierValue?: string
  readonly?: boolean
  href?: string
  showOptionDescription?: boolean
  quickEntry?: boolean
}>(), {
  modelValue: '',
  displayValue: '',
  options: () => [],
  loading: false,
  disabled: false,
  invalid: false,
  placeholder: '搜索并选择',
  readonly: false,
  href: '',
  showOptionDescription: true,
  quickEntry: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  search: [query: string]
  select: [option: ZLinkOption]
  activate: [event: Event]
  'advanced-search': []
  'quick-entry': []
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
const focused = ref(false)
const showIdentifierDisplay = computed(() =>
  !!props.modelValue && !!props.identifierValue && (props.readonly || !focused.value),
)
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
  focused.value = true
  if (props.disabled || props.readonly) return
  open.value = true
  emit('search', query.value)
}

function onBlur() {
  focused.value = false
  open.value = false
}


let readonlyPointerStart: { x: number; y: number } | null = null
let readonlyPointerMoved = false

function trackReadonlyPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  readonlyPointerStart = { x: event.clientX, y: event.clientY }
  readonlyPointerMoved = false
}

function trackReadonlyPointerMove(event: PointerEvent) {
  if (!readonlyPointerStart) return
  if (Math.hypot(event.clientX - readonlyPointerStart.x, event.clientY - readonlyPointerStart.y) >= 4) {
    readonlyPointerMoved = true
  }
}

function activateReadonly(event: Event) {
  if (!props.readonly || props.disabled) return
  const selection = window.getSelection()
  if (readonlyPointerMoved || (selection && !selection.isCollapsed)) {
    event.preventDefault()
    readonlyPointerStart = null
    readonlyPointerMoved = false
    return
  }
  readonlyPointerStart = null
  readonlyPointerMoved = false
  emit('activate', event)
}

function focusInputUnlessSelecting() {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed) inputElement.value?.focus()
}

function choose(option: ZLinkOption) {
  query.value = option.label
  open.value = false
  activeIndex.value = -1
  emit('update:modelValue', option.id)
  emit('select', option)
  inputElement.value?.blur()
}

function clear() {
  query.value = ''
  open.value = false
  emit('update:modelValue', '')
  emit('search', '')
}

function onKeydown(event: KeyboardEvent) {
  if (props.readonly) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      emit('activate', event)
    }
    return
  }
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
  <div class="group relative min-w-0">
    <template v-if="readonly">
      <div
        v-if="!disabled && href && modelValue"
        class="ztx-form-readonly-value flex h-ztx-control w-full min-w-0 items-center overflow-hidden rounded-ztx-sm border border-ztx-disabled-border bg-ztx-disabled-bg px-2.5 text-ztx-body text-ztx-disabled-text cursor-default"
      >
        <a
          v-bind="$attrs"
          :href="href"
          :aria-invalid="invalid || undefined"
          :title="displayValue"
          data-testid="link-select-readonly-link"
          draggable="false"
          class="link-select-readonly-link inline-flex min-w-0 max-w-full items-center select-text cursor-pointer hover:underline hover:underline-offset-2 focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-2"
          @pointerdown.capture="trackReadonlyPointerDown"
          @pointermove.capture="trackReadonlyPointerMove"
          @pointercancel="readonlyPointerStart = null; readonlyPointerMoved = false"
          @click="activateReadonly"
          @dragstart.prevent
        >
          <span data-testid="link-select-readonly-text" class="link-select-readonly-text min-w-0 select-text cursor-pointer">{{ displayValue }}</span>
        </a>
      </div>
      <div
        v-else
        v-bind="$attrs"
        role="textbox"
        aria-readonly="true"
        :title="displayValue"
        :tabindex="$attrs['data-grid-cell'] ? 0 : undefined"
        data-testid="link-select-readonly-value"
        class="ztx-form-readonly-value flex h-ztx-control w-full min-w-0 items-center overflow-hidden rounded-ztx-sm border border-ztx-disabled-border bg-ztx-disabled-bg px-2.5 text-ztx-body text-ztx-disabled-text select-text cursor-default"
      >{{ displayValue }}</div>
    </template>
    <template v-else>
      <input
        v-bind="$attrs"
        ref="inputElement"
        :value="query"
        type="text"
        :role="readonly ? 'link' : 'combobox'"
        :aria-autocomplete="readonly ? undefined : 'list'"
        :aria-expanded="readonly ? 'false' : open"
        :aria-controls="readonly ? undefined : listId"
        :aria-activedescendant="activeIndex >= 0 ? listId + '-' + activeIndex : undefined"
        :aria-invalid="invalid || undefined"
        :disabled="disabled"
        :readonly="readonly"
        :placeholder="placeholder"
        class="ztx-link-select-input ztx-control-focus h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text transition-[border-color,box-shadow] disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100 read-only:cursor-text read-only:select-text read-only:border-ztx-disabled-border read-only:bg-ztx-disabled-bg read-only:text-ztx-disabled-text"
        :class="[
          invalid ? 'border-ztx-danger' : 'border-ztx-border-strong',
          (modelValue || query) && !disabled && !readonly ? 'pe-10' : '',
          showIdentifierDisplay ? 'has-composite-display' : '',
        ]"
        @input="onInput"
        @focus="onFocus"
        @blur="onBlur"
        @click="activateReadonly"
        @keydown="onKeydown"
      >
      <div
        v-if="showIdentifierDisplay"
        data-testid="link-select-composite-display"
        aria-hidden="true"
        class="pointer-events-auto absolute inset-y-0 left-0 z-[1] flex min-w-0 items-center overflow-hidden ps-2.5 text-ztx-body select-text cursor-text"
        :class="readonly ? 'right-0 pe-2.5 text-ztx-disabled-text' : 'right-10 text-ztx-text'"
        :title="identifierValue + '|' + displayValue"
        @click="focusInputUnlessSelecting"
      ><span data-testid="link-select-identifier" class="link-select-identifier">{{ identifierValue }}</span><span class="shrink-0">|</span><span data-testid="link-select-label" class="link-select-label">{{ displayValue }}</span></div>
      <ZClearButton
        v-if="!disabled && !readonly && (modelValue || query)"
        label="清除关联"
        @click="clear"
      />
    </template>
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
        :aria-label="identifierValue !== undefined && option.description ? option.description + '|' + option.label : undefined"
        @mousedown.prevent
        @click="choose(option)"
      >
        <span v-if="identifierValue !== undefined && option.description" class="flex min-w-0 items-center text-ztx-body"><span class="max-w-[40%] shrink-0 truncate text-ztx-muted">{{ option.description }}</span><span class="shrink-0">|</span><span class="min-w-0 flex-1 truncate ps-0.5 text-ztx-text">{{ option.label }}</span></span>
        <template v-else>
          <span class="text-ztx-body text-ztx-text">{{ option.label }}</span>
          <span v-if="showOptionDescription && option.description" class="text-ztx-caption text-ztx-muted">{{ option.description }}</span>
        </template>
      </button>
      <button
        v-if="quickEntry"
        type="button"
        data-testid="link-select-quick-entry"
        class="flex w-full items-center justify-center px-3 py-2 text-ztx-caption font-medium text-ztx-primary-strong hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:bg-ztx-surface-warm"
        @mousedown.prevent
        @click="open = false; activeIndex = -1; emit('quick-entry')"
      >新建档案</button>
      <button
        type="button"
        data-testid="link-select-advanced-search"
        class="mt-1 flex w-full items-center justify-center border-t border-ztx-border px-3 py-2 text-ztx-caption font-medium text-ztx-primary-strong hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:bg-ztx-surface-warm"
        @mousedown.prevent
        @click="open = false; activeIndex = -1; emit('advanced-search')"
      >高级搜索</button>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.link-select-readonly-link,
.link-select-readonly-link * {
  cursor: pointer !important;
  user-select: text !important;
  -webkit-user-select: text !important;
}

.ztx-link-select-input.has-composite-display {
  color: transparent !important;
  -webkit-text-fill-color: transparent;
  caret-color: transparent;
}

.link-select-identifier {
  flex: 0 4 auto;
  min-width: 0;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-select-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (pointer: coarse) {
  .ztx-link-select-input {
    min-height: 40px;
    padding-inline-end: 3rem;
  }
}
</style>
