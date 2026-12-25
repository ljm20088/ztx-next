<script setup lang="ts">
import { computed, ref, watch } from 'vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  precision?: number
  min?: string | number
  max?: string | number
  step?: string | number
  disabled?: boolean
  readonly?: boolean
  invalid?: boolean
  showStepper?: boolean
  allowNegative?: boolean
  size?: 'sm' | 'md' | 'lg'
}>(), {
  disabled: false,
  readonly: false,
  invalid: false,
  showStepper: false,
  allowNegative: true,
  size: 'md',
})

const model = defineModel<string>({ default: '' })
const emit = defineEmits<{ enter: []; valueChange: [value: string] }>()
const focused = ref(false)
const draft = ref(formatGrouped(model.value))
const effectivePrecision = computed(() => props.precision === undefined
  ? undefined
  : Math.max(0, Math.min(8, Math.trunc(props.precision))))
const effectiveInvalid = computed(() => props.invalid || isOutOfRange(model.value))

function formatGrouped(value: string) {
  const clean = String(value ?? '').replace(/,/g, '')
  if (!clean || clean === '-') return clean
  const negative = clean.startsWith('-')
  const unsigned = negative ? clean.slice(1) : clean
  const dot = unsigned.indexOf('.')
  const integer = dot >= 0 ? unsigned.slice(0, dot) : unsigned
  const fraction = dot >= 0 ? unsigned.slice(dot + 1) : undefined
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (negative ? '-' : '') + grouped + (fraction === undefined ? '' : '.' + fraction)
}

function sanitize(raw: string) {
  const source = String(raw ?? '').replace(/[\s,，]/g, '')
  const negative = props.allowNegative && source.startsWith('-')
  const unsigned = source.replace(/-/g, '')
  const numeric = unsigned.replace(/[^\d.]/g, '')
  const firstDot = numeric.indexOf('.')
  const hasDot = firstDot >= 0
  const integer = (hasDot ? numeric.slice(0, firstDot) : numeric) || (hasDot ? '0' : '')
  let fraction = hasDot ? numeric.slice(firstDot + 1).replace(/\./g, '') : ''
  if (effectivePrecision.value !== undefined) fraction = fraction.slice(0, effectivePrecision.value)
  return (negative ? '-' : '') + integer + (hasDot && effectivePrecision.value !== 0 ? '.' + fraction : '')
}

function isComplete(value: string) {
  return value === '' || /^-?\d+(?:\.\d*)?$/.test(value)
}

function parseDecimal(value: string | number | undefined) {
  if (value === undefined) return undefined
  const text = String(value).replace(/,/g, '')
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return undefined
  const fraction = match[3] ?? ''
  const digits = BigInt((match[2] + fraction) || '0')
  return { value: match[1] ? -digits : digits, scale: fraction.length }
}

function compareDecimal(left: string, right: string | number) {
  const a = parseDecimal(left)
  const b = parseDecimal(right)
  if (!a || !b) return 0
  const scale = Math.max(a.scale, b.scale)
  const factorA = 10n ** BigInt(scale - a.scale)
  const factorB = 10n ** BigInt(scale - b.scale)
  const valueA = a.value * factorA
  const valueB = b.value * factorB
  return valueA < valueB ? -1 : valueA > valueB ? 1 : 0
}

function addDecimal(left: string, right: string) {
  const a = parseDecimal(left)
  const b = parseDecimal(right)
  if (!a || !b) return left
  const scale = Math.max(a.scale, b.scale)
  const value = a.value * (10n ** BigInt(scale - a.scale)) + b.value * (10n ** BigInt(scale - b.scale))
  const negative = value < 0n
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0')
  const whole = scale > 0 ? digits.slice(0, -scale) : digits
  const fraction = scale > 0 ? digits.slice(-scale) : ''
  return (negative ? '-' : '') + whole + (scale > 0 ? '.' + fraction : '')
}

function isOutOfRange(value: string) {
  if (!value || value === '-') return false
  if (props.min !== undefined && compareDecimal(value, props.min) < 0) return true
  if (props.max !== undefined && compareDecimal(value, props.max) > 0) return true
  return false
}

function syncDraft(value: string) {
  if (!focused.value) draft.value = formatGrouped(value)
}

watch(model, value => syncDraft(value))
watch(() => [props.precision, props.min, props.max] as const, () => syncDraft(model.value))

function commit(next: string) {
  if (next !== model.value) {
    model.value = next
    emit('valueChange', next)
  }
}

function handleInput(event: Event) {
  const element = event.target as HTMLInputElement
  const next = sanitize(element.value)
  if (element.value !== next) element.value = next
  draft.value = next
  if (isComplete(next)) commit(next)
}

function handleFocus() {
  focused.value = true
  draft.value = String(model.value ?? '')
}

function handleBlur() {
  focused.value = false
  if (isComplete(draft.value)) commit(draft.value)
  else draft.value = String(model.value ?? '')
  draft.value = formatGrouped(model.value)
}

function handlePaste(event: ClipboardEvent) {
  const clipboard = event.clipboardData?.getData('text')
  if (clipboard === undefined) return
  event.preventDefault()
  const element = event.target as HTMLInputElement
  const source = element.value
  const start = element.selectionStart ?? source.length
  const end = element.selectionEnd ?? source.length
  const next = sanitize(source.slice(0, start) + clipboard + source.slice(end))
  draft.value = next
  element.value = next
  if (isComplete(next)) commit(next)
  const cursor = Math.min(next.length, start + sanitize(clipboard).length)
  element.setSelectionRange(cursor, cursor)
}

function stepAmount() {
  const step = props.step === undefined || String(props.step) === 'any'
    ? (effectivePrecision.value === undefined || effectivePrecision.value === 0
        ? '1'
        : '0.' + '0'.repeat(Math.max(0, effectivePrecision.value - 1)) + '1')
    : String(props.step)
  return parseDecimal(step) ? step : '1'
}

function stepBy(direction: 1 | -1) {
  if (props.disabled || props.readonly) return
  const current = model.value || (direction > 0 ? String(props.min ?? '0') : String(props.max ?? '0'))
  let next = addDecimal(current, direction > 0 ? stepAmount() : '-' + stepAmount())
  if (props.min !== undefined && compareDecimal(next, props.min) < 0) next = String(props.min)
  if (props.max !== undefined && compareDecimal(next, props.max) > 0) next = String(props.max)
  commit(next)
  draft.value = focused.value ? next : formatGrouped(next)
}

function handleKeydown(event: KeyboardEvent) {
  if (props.showStepper && !props.disabled && !props.readonly) {
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      stepBy(1)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      stepBy(-1)
    }
  }
}

const canDecrease = computed(() => {
  if (props.disabled || props.readonly) return false
  if (!model.value) return props.min === undefined || compareDecimal('0', props.min) > 0
  return props.min === undefined || compareDecimal(model.value, props.min) > 0
})
const canIncrease = computed(() => {
  if (props.disabled || props.readonly) return false
  if (!model.value) return props.max === undefined || compareDecimal('0', props.max) < 0
  return props.max === undefined || compareDecimal(model.value, props.max) < 0
})
</script>

<template>
  <div class="ztx-input-number relative flex min-w-0 items-center">
    <input
      v-bind="$attrs"
      :value="focused ? draft : formatGrouped(model)"
      type="text"
      inputmode="decimal"
      :readonly="readonly"
      :disabled="disabled"
      :aria-invalid="effectiveInvalid || undefined"
      :aria-readonly="readonly || undefined"
      class="ztx-input-number__input ztx-control-focus h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface px-2.5 text-right text-ztx-body tabular-nums text-ztx-text transition-[border-color,box-shadow] placeholder:text-ztx-muted read-only:cursor-text read-only:select-text read-only:border-ztx-disabled-border read-only:bg-ztx-disabled-bg read-only:text-ztx-disabled-text disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
      :class="[
        effectiveInvalid ? 'border-ztx-danger' : 'border-ztx-border-strong',
        size === 'sm' ? 'h-ztx-control-sm' : '',
        size === 'lg' ? 'h-ztx-control-lg' : '',
        showStepper ? 'pe-16' : '',
      ]"
      @input="handleInput"
      @focus="handleFocus"
      @blur="handleBlur"
      @paste="handlePaste"
      @keydown="handleKeydown"
      @keydown.enter.prevent="emit('enter')"
    >
    <div v-if="showStepper" class="absolute inset-y-0 right-1 flex flex-col justify-center gap-0.5">
      <button
        type="button"
        aria-label="增加数值"
        class="grid h-3.5 w-6 place-items-center rounded text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-icon"
        :disabled="!canIncrease"
        @mousedown.prevent
        @click="stepBy(1)"
      >+</button>
      <button
        type="button"
        aria-label="减少数值"
        class="grid h-3.5 w-6 place-items-center rounded text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-icon"
        :disabled="!canDecrease"
        @mousedown.prevent
        @click="stepBy(-1)"
      >−</button>
    </div>
  </div>
</template>
