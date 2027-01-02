<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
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
  readonly?: boolean
  invalid?: boolean
  ariaLabel?: string
  ariaDescribedby?: string
  triggerClass?: string
  layer?: 'popover' | 'dialog'
}>(), {
  placeholder: '请选择',
  required: false,
  disabled: false,
  readonly: false,
  invalid: false,
  layer: 'popover',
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
const triggerElement = ref<HTMLElement | null>(null)
const open = ref(false)
let tabbingOut = false
let tabbingOutBackward = false
let tabTarget: HTMLElement | null = null
function handleCloseAutoFocus(event: Event) {
  if (!tabbingOut) return
  // 阻止 Select 默认把焦点恢复到触发器；目标在 Tab 按下时、Portal 尚未卸载前已确定。
  event.preventDefault()
  tabbingOut = false
  // 等 Portal 与焦点守卫完成关闭后再聚焦，避免关闭流程覆盖用户的 Tab 意图。
  void nextTick(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = tabTarget
        tabTarget = null
        if (target?.isConnected) target.focus()
        else triggerElement.value?.focus()
      })
    })
  })
}
function syncTriggerAccessibility() {
  const element = triggerElement.value
  if (!element) return
  if (props.required) element.setAttribute('aria-required', 'true')
  else element.removeAttribute('aria-required')
  if (props.invalid) element.setAttribute('aria-invalid', 'true')
  else element.removeAttribute('aria-invalid')
  if (props.ariaDescribedby) element.setAttribute('aria-describedby', props.ariaDescribedby)
  else element.removeAttribute('aria-describedby')
}
function setTriggerElement(instance: unknown) {
  if (typeof HTMLElement === 'undefined') return
  let element: HTMLElement | null = null
  if (instance instanceof HTMLElement) element = instance
  else if (instance && typeof instance === 'object' && '$el' in instance) {
    const root = (instance as { $el?: unknown }).$el
    if (root instanceof HTMLElement) element = root
  }
  triggerElement.value = element
  void nextTick(syncTriggerAccessibility)
}
watch(
  () => [props.required, props.invalid, props.ariaDescribedby] as const,
  () => { void nextTick(syncTriggerAccessibility) },
)
const triggerStyle = computed(() => {
  const classes = props.triggerClass?.split(' ') ?? []
  return classes.includes('w-full') || classes.includes('!w-full')
    ? { width: '100%' }
    : undefined
})
function findAdjacentTabbableElement(backward: boolean): HTMLElement | null {
  const trigger = triggerElement.value
  if (!trigger) return null
  const selector = [
    'a[href]',
    'area[href]',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'button:not([disabled])',
    'iframe',
    'object',
    'embed',
    '[contenteditable="true"]',
    '[tabindex]',
  ].join(',')
  const candidates = [...document.querySelectorAll<HTMLElement>(selector)]
    .filter(element =>
      element.tabIndex >= 0
      && !element.hasAttribute('hidden')
      && element.getAttribute('aria-hidden') !== 'true'
      // Select 弹层中的选项属于 Portal，关闭时会被卸载，不能作为 Tab 的下一个目标。
      && !element.closest('[role="listbox"]')
      && !element.closest('[inert]')
      && getComputedStyle(element).visibility !== 'hidden'
      && element.getClientRects().length > 0,
    )
  // 正 tabindex 先于自然顺序；同一组保持 DOM 顺序。
  candidates.sort((a, b) => {
    const aIndex = a.tabIndex > 0 ? a.tabIndex : Number.MAX_SAFE_INTEGER
    const bIndex = b.tabIndex > 0 ? b.tabIndex : Number.MAX_SAFE_INTEGER
    return aIndex - bIndex
  })
  const triggerIndex = candidates.indexOf(trigger)
  if (triggerIndex >= 0) {
    return candidates[triggerIndex + (backward ? -1 : 1)] ?? null
  }
  // 个别 Reka/Vue ref 生命周期中，触发器可能不在当前候选快照内；
  // 此时用 DOM 相对顺序定位邻近控件，不让缺失的 index 使 Tab 失效。
  const relativeCandidates = candidates.filter(element => {
    const position = trigger.compareDocumentPosition(element)
    return backward
      ? Boolean(position & Node.DOCUMENT_POSITION_PRECEDING)
      : Boolean(position & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  return backward ? relativeCandidates.at(-1) ?? null : relativeCandidates[0] ?? null
}

function handleContentKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    // Tab 离开列表时关闭弹层，并按触发器在文档中的位置移动到前 / 后一个可聚焦控件。
    event.preventDefault()
    event.stopPropagation()
    tabbingOutBackward = event.shiftKey
    tabTarget = findAdjacentTabbableElement(tabbingOutBackward)
    tabbingOut = true
    open.value = false
    return
  }
  if (event.key === 'Escape') {
    // Escape 显式关闭 Portal，避免依赖内部键盘监听器的事件顺序。
    event.preventDefault()
    open.value = false
    // Then 关闭后将焦点恢复到真实的 SelectTrigger。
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
  <template v-if="readonly">
    <div
      v-bind="$attrs"
      :id="id"
      role="textbox"
      aria-readonly="true"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :aria-describedby="ariaDescribedby || undefined"
      :aria-required="required || undefined"
      :title="selectedLabel"
      :tabindex="$attrs['data-grid-cell'] ? 0 : undefined"
      @keydown="emit('keydown', $event)"
      class="ztx-form-readonly-value flex h-ztx-control w-full min-w-0 items-center overflow-hidden rounded-ztx-sm border border-ztx-disabled-border bg-ztx-disabled-bg px-2.5 text-ztx-body text-ztx-disabled-text select-text cursor-default"
    >{{ selectedLabel }}</div>
    <select
      v-if="name"
      class="ztx-select-form-value"
      :name="name"
      :value="model"
      :required="required"
      :disabled="disabled || readonly"
      tabindex="-1"
      aria-hidden="true"
      @change="model = ($event.target as HTMLSelectElement).value"
    >
      <option v-if="!hasEmptyOption" value="" disabled>{{ placeholder }}</option>
      <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">
        {{ option.label }}
      </option>
    </select>
  </template>
  <template v-else>
  <SelectRoot v-model="selectModel" v-model:open="open" :disabled="disabled" :required="false" :loop="true">
    <SelectTrigger
      :ref="setTriggerElement"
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
        'ztx-control-focus group inline-flex h-ztx-control min-w-0 items-center justify-between gap-2 rounded-ztx-sm border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text outline-none transition-[border-color,background-color,box-shadow] hover:bg-ztx-surface-soft active:bg-ztx-surface-soft disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100',
        invalid ? 'border-ztx-danger' : 'border-ztx-border-strong',
        triggerClass,
      ]"
    >
      <span class="min-w-0 truncate text-left" :class="{ 'text-ztx-muted': !model }">{{ selectedLabel }}</span>
      <ChevronDown v-if="!disabled" :size="14" class="shrink-0 text-ztx-muted group-disabled:text-ztx-disabled-icon" aria-hidden="true" />
    </SelectTrigger>
    <select
      v-if="name"
      class="ztx-select-form-value"
      :name="name"
      :value="model"
      :required="required"
      :disabled="disabled"
      tabindex="-1"
      aria-hidden="true"
      @change="model = ($event.target as HTMLSelectElement).value"
    >
      <option v-if="!hasEmptyOption" value="" disabled>{{ placeholder }}</option>
      <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">
        {{ option.label }}
      </option>
    </select>
    <SelectPortal>
      <SelectContent
        position="popper"
        side="bottom"
        align="start"
        :side-offset="4"
        @keydown.capture="handleContentKeydown"
        @close-auto-focus="handleCloseAutoFocus"
        :data-ztx-select-layer="layer"
        :style="{ zIndex: layer === 'dialog' ? 'calc(var(--ztx-layer-dialog) + 1)' : 'var(--ztx-layer-popover)' }"
        class="min-w-[var(--reka-select-trigger-width)] max-h-[var(--reka-select-content-available-height)] overflow-hidden rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 text-ztx-body text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <SelectViewport data-ztx-select-scrollport class="max-h-[var(--reka-select-content-available-height)] overflow-y-auto">
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value === '' ? emptyOptionValue : option.value"
            :disabled="option.disabled"
            class="ztx-select-option outline-none flex min-h-8 w-full cursor-default items-center rounded-ztx-sm px-2.5 py-1.5 text-left transition-colors data-[highlighted]:bg-ztx-surface-warm data-[state=checked]:bg-ztx-accent-soft data-[state=checked]:font-semibold data-[state=checked]:text-ztx-primary-strong data-[disabled]:cursor-not-allowed data-[disabled]:text-ztx-disabled-text"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
  </template>
</template>

<style scoped>
@media (pointer: coarse) {
  :deep(.ztx-select-option) {
    min-height: 40px;
  }
}

:deep([data-ztx-select-layer='dialog']) {
  z-index: calc(var(--ztx-layer-dialog) + 1) !important;
}

.ztx-select-form-value {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
