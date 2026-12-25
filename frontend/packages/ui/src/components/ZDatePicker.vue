<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import {
  PopoverAnchor,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
} from 'reka-ui'
import ZClearButton from './ZClearButton.vue'
import {
  addIsoDateDays,
  getCalendarDates,
  getLocalTodayIsoDate,
  isIsoDate,
} from '../date'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue?: string
  id?: string
  name?: string
  min?: string
  max?: string
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  clearable?: boolean
  placeholder?: string
  ariaLabel?: string
}>(), {
  modelValue: '',
  disabled: false,
  invalid: false,
  required: false,
  clearable: true,
  placeholder: '',
  ariaLabel: '选择日期',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  valueChange: [value: string]
  validationChange: [invalid: boolean]
  enter: []
}>()

defineSlots<{ shortcuts?: () => unknown }>()

const open = ref(false)
const focusCalendarOnOpen = ref(false)
const returnFocusToInputOnClose = ref(false)
const suppressNextFocusOpen = ref(false)
const dateInputElement = ref<HTMLInputElement | null>(null)
const selectingMonthYear = ref(false)
const draft = ref(props.modelValue)
const draftInvalid = ref(false)
const today = ref(getLocalTodayIsoDate())
const initialDate = isIsoDate(props.modelValue) ? props.modelValue : today.value
const activeDate = ref(initialDate)
const preferredDay = ref(Number(initialDate.slice(8, 10)))
const visibleMonth = ref(activeDate.value.slice(0, 7) + '-01')
const calendarDates = computed(() => getCalendarDates(visibleMonth.value))
const calendarGrid = ref<HTMLElement | null>(null)
const monthLabel = computed(() => {
  const [year, month] = visibleMonth.value.split('-')
  return `${year} 年 ${Number(month)} 月`
})
const effectiveInvalid = computed(() => props.invalid || draftInvalid.value)
watch(draftInvalid, invalid => emit('validationChange', invalid))

function isOutOfRange(value: string): boolean {
  return (!!props.min && value < props.min) || (!!props.max && value > props.max)
}

function clampDate(value: string): string {
  if (props.min && value < props.min) return props.min
  if (props.max && value > props.max) return props.max
  return value
}

function dateInMonth(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

function isMonthOutOfRange(year: number, month: number): boolean {
  const first = `${year}-${String(month).padStart(2, '0')}-01`
  const last = dateInMonth(year, month, 31)
  return (!!props.min && last < props.min) || (!!props.max && first > props.max)
}

function isYearOutOfRange(year: number): boolean {
  if (year < 1 || year > 9999) return true
  return (!!props.min && `${year}-12-31` < props.min) ||
    (!!props.max && `${year}-01-01` > props.max)
}

function adjacentMonth(amount: number): { year: number; month: number } {
  const [year, month] = visibleMonth.value.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + amount, 1))
  return { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1 }
}

function isAdjacentMonthOutOfRange(amount: number): boolean {
  const target = adjacentMonth(amount)
  return target.year < 1 || target.year > 9999 || isMonthOutOfRange(target.year, target.month)
}

function updateDraft(value: string) {
  draft.value = value
  if (!value) {
    draftInvalid.value = props.required
    emit('update:modelValue', '')
    emit('valueChange', '')
    return
  }
  if (isIsoDate(value) && !isOutOfRange(value)) {
    draftInvalid.value = false
    emit('update:modelValue', value)
    emit('valueChange', value)
    activeDate.value = value
    preferredDay.value = Number(value.slice(8, 10))
    visibleMonth.value = value.slice(0, 7) + '-01'
    return
  }
  draftInvalid.value = true
}

function handleInput(event: Event) {
  const input = event.target as HTMLInputElement
  const raw = input.value
  // Given Pad 数字键盘只能输入数字，When 用户录入完整的 YYYYMMDD，Then 自动转换为标准 ISO 日期。
  const value = /^\d{8}$/.test(raw)
    ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
    : raw
  if (value !== raw) {
    input.value = value
    input.setSelectionRange(value.length, value.length)
  }
  updateDraft(value)
}

function validateDraft() {
  if (!draft.value) {
    draftInvalid.value = props.required
    return
  }
  draftInvalid.value = !isIsoDate(draft.value) || isOutOfRange(draft.value)
}

function commitDraft() {
  validateDraft()
  if (!draftInvalid.value && draft.value) {
    emit('update:modelValue', draft.value)
    emit('valueChange', draft.value)
    returnFocusToInputOnClose.value = true
    open.value = false
  }
  emit('enter')
}

function selectDate(value: string) {
  if (props.disabled || isOutOfRange(value)) return
  draft.value = value
  draftInvalid.value = false
  preferredDay.value = Number(value.slice(8, 10))
  activeDate.value = value
  visibleMonth.value = value.slice(0, 7) + '-01'
  emit('update:modelValue', value)
  emit('valueChange', value)
  returnFocusToInputOnClose.value = true
  open.value = false
}

function toggleMonthYearPicker() {
  selectingMonthYear.value = !selectingMonthYear.value
}

function changePickerYear(amount: number) {
  const [year, month] = visibleMonth.value.split('-').map(Number)
  const nextYear = year + amount
  if (isYearOutOfRange(nextYear)) return
  // 保留用户原本选择的日序；例如 2 月 29 日切到非闰年后，再选 3 月仍回到 29 日。
  activeDate.value = clampDate(dateInMonth(nextYear, month, preferredDay.value))
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
}

function selectMonth(month: number) {
  const [year] = visibleMonth.value.split('-').map(Number)
  if (isMonthOutOfRange(year, month)) return
  activeDate.value = clampDate(dateInMonth(year, month, preferredDay.value))
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
  selectingMonthYear.value = false
  focusActiveDate()
}

function changeMonth(amount: number) {
  const target = adjacentMonth(amount)
  if (target.year < 1 || target.year > 9999 || isMonthOutOfRange(target.year, target.month)) return
  activeDate.value = clampDate(dateInMonth(target.year, target.month, preferredDay.value))
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
}

function focusActiveDate() {
  void nextTick(() => {
    const grid = calendarGrid.value
    if (!grid) return
    const target = grid.querySelector<HTMLButtonElement>(
      '[data-date="' + activeDate.value + '"]:not(:disabled)',
    ) ?? grid.querySelector<HTMLButtonElement>('[data-date]:not(:disabled)')
    if (!target) return
    activeDate.value = target.dataset.date ?? activeDate.value
    preferredDay.value = Number(activeDate.value.slice(8, 10))
    target.focus()
  })
}

function moveActiveDate(days: number) {
  const next = addIsoDateDays(activeDate.value, days)
  if (isOutOfRange(next)) return
  activeDate.value = next
  preferredDay.value = Number(next.slice(8, 10))
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
  selectingMonthYear.value = false
  focusActiveDate()
}

function onCalendarKeydown(event: KeyboardEvent) {
  const weekday = (new Date(activeDate.value + 'T00:00:00Z').getUTCDay() + 6) % 7
  switch (event.key) {
    case 'ArrowLeft': event.preventDefault(); moveActiveDate(-1); break
    case 'ArrowRight': event.preventDefault(); moveActiveDate(1); break
    case 'ArrowUp': event.preventDefault(); moveActiveDate(-7); break
    case 'ArrowDown': event.preventDefault(); moveActiveDate(7); break
    case 'Home': event.preventDefault(); moveActiveDate(-weekday); break
    case 'End': event.preventDefault(); moveActiveDate(6 - weekday); break
    case 'PageUp': event.preventDefault(); changeMonth(-1); focusActiveDate(); break
    case 'PageDown': event.preventDefault(); changeMonth(1); focusActiveDate(); break
    case 'Enter':
    case ' ':
      if ((event.target as HTMLElement).matches('[data-date]')) {
        event.preventDefault()
        selectDate(activeDate.value)
      }
      break
  }
}

function selectToday() {
  if (!isOutOfRange(today.value)) selectDate(today.value)
}

function clearDate() {
  draft.value = ''
  draftInvalid.value = props.required
  selectingMonthYear.value = false
  emit('update:modelValue', '')
  emit('valueChange', '')
  open.value = false
}

function handleInputFocus() {
  if (suppressNextFocusOpen.value) {
    suppressNextFocusOpen.value = false
    return
  }
  open.value = true
}

function handleOpenAutoFocus(event: Event) {
  event.preventDefault()
  void nextTick(() => {
    if (focusCalendarOnOpen.value) {
      focusCalendarOnOpen.value = false
      focusActiveDate()
      return
    }
    dateInputElement.value?.focus({ preventScroll: true })
  })
}

function handleCloseAutoFocus(event: Event) {
  if (!returnFocusToInputOnClose.value) return
  event.preventDefault()
  returnFocusToInputOnClose.value = false
  suppressNextFocusOpen.value = true
  void nextTick(() => {
    dateInputElement.value?.focus({ preventScroll: true })
    if (suppressNextFocusOpen.value) suppressNextFocusOpen.value = false
  })
}

function handleEscapeKeyDown() {
  returnFocusToInputOnClose.value = true
}

function openCalendarFromKeyboard() {
  if (props.disabled) return
  if (open.value) {
    focusActiveDate()
    return
  }
  focusCalendarOnOpen.value = true
  open.value = true
}

function handleInputBlur() {
  // Given 用户使用简写日期输入，When 离开日期输入框，Then 月、日补齐为两位后再校验和提交。
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(draft.value)
  if (match) {
    const normalized = `${match[1]}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`
    if (normalized !== draft.value) {
      draft.value = normalized
      updateDraft(normalized)
      return
    }
  }
  validateDraft()
}

function handlePopoverFocusOutside(event: CustomEvent<{ originalEvent: FocusEvent }>) {
  // 输入框是 Popover 的锚点；焦点回到输入框时不应关闭日历，焦点移到其他字段时仍由 Reka 正常关闭。
  if (event.detail.originalEvent.target === dateInputElement.value) {
    event.preventDefault()
  }
}

watch(() => props.modelValue, value => {
  draft.value = value
  draftInvalid.value = false
  if (isIsoDate(value)) {
    activeDate.value = value
    preferredDay.value = Number(value.slice(8, 10))
    visibleMonth.value = value.slice(0, 7) + '-01'
  }
})

watch(() => [props.min, props.max], () => {
  if (!open.value) return
  activeDate.value = clampDate(activeDate.value)
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
  focusActiveDate()
})

watch(open, value => {
  if (!value) {
    selectingMonthYear.value = false
    focusCalendarOnOpen.value = false
    return
  }
  today.value = getLocalTodayIsoDate()
  activeDate.value = isIsoDate(props.modelValue) && !isOutOfRange(props.modelValue)
    ? props.modelValue
    : clampDate(today.value)
  preferredDay.value = Number(activeDate.value.slice(8, 10))
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
})
</script>

<template>
  <PopoverRoot v-model:open="open" :modal="false">
    <PopoverAnchor as-child>
      <div data-ztx-date-control class="ztx-date-control group relative flex w-full min-w-0 items-center">
        <input
          v-bind="$attrs"
          ref="dateInputElement"
          :id="id"
          :name="name"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          maxlength="10"
          :value="draft"
          :placeholder="placeholder"
          :required="required"
          :aria-label="ariaLabel"
          :aria-required="required || undefined"
          :aria-invalid="effectiveInvalid || undefined"
          aria-haspopup="dialog"
          :aria-expanded="open"
          :disabled="disabled"
          :data-ztx-date-input="true"
          class="ztx-date-input ztx-control-focus h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface ps-2.5 text-ztx-body tabular-nums text-ztx-text transition-[border-color,box-shadow] placeholder:text-ztx-muted disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
          :class="[effectiveInvalid ? 'border-ztx-danger' : 'border-ztx-border-strong', clearable && draft && !disabled ? 'pe-10' : 'pe-2.5']"
          @input="handleInput"
          @focus="handleInputFocus"
          @click="handleInputFocus"
          @change="validateDraft"
          @blur="handleInputBlur"
          @keydown.enter.prevent="commitDraft"
          @keydown.alt.down.prevent="openCalendarFromKeyboard"
        >
        <ZClearButton v-if="clearable && draft && !disabled" label="清除日期" tabindex="-1" @click="clearDate" />
      </div>
    </PopoverAnchor>
    <PopoverPortal>
      <PopoverContent
        role="dialog"
        :aria-label="ariaLabel + '日历'"
        data-ztx-overlay
        data-ztx-date-calendar
        :side-offset="4"
        align="start"
        :avoid-collisions="true"
        :collision-padding="8"
        :prioritize-position="true"
        :fallback-axis-side-direction="'start'"
        :sticky="'always'"
        :position-strategy="'fixed'"
        @open-auto-focus="handleOpenAutoFocus"
        @close-auto-focus="handleCloseAutoFocus"
        @escape-key-down="handleEscapeKeyDown"
        @focus-outside="handlePopoverFocusOutside"
        @keydown="onCalendarKeydown"
        class="z-[var(--ztx-layer-popover)] w-[20.5rem] max-w-[calc(100vw-1rem)] max-h-[var(--reka-popover-content-available-height)] overflow-y-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-3 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="上个月"
            :disabled="disabled || isAdjacentMonthOutOfRange(-1)"
            class="grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-text"
            @click="changeMonth(-1)"
          >
            <ChevronLeft :size="16" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="min-h-10 rounded-ztx-sm px-2 text-ztx-body font-semibold hover:bg-ztx-surface-warm ztx-focus-ring"
            aria-label="选择月份和年份"
            :aria-expanded="selectingMonthYear"
            @click="toggleMonthYearPicker"
          >{{ monthLabel }}</button>
          <button
            type="button"
            aria-label="下个月"
            :disabled="disabled || isAdjacentMonthOutOfRange(1)"
            class="grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-text"
            @click="changeMonth(1)"
          >
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
        </div>
        <div v-if="selectingMonthYear" data-ztx-month-year-picker class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <button type="button" aria-label="上一年" :disabled="disabled || isYearOutOfRange(Number(visibleMonth.slice(0, 4)) - 1)" class="min-h-10 min-w-10 rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-text" @click="changePickerYear(-1)">‹</button>
            <strong aria-live="polite" class="text-ztx-body font-semibold">{{ visibleMonth.slice(0, 4) }} 年</strong>
            <button type="button" aria-label="下一年" :disabled="disabled || isYearOutOfRange(Number(visibleMonth.slice(0, 4)) + 1)" class="min-h-10 min-w-10 rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-text" @click="changePickerYear(1)">›</button>
          </div>
          <div class="grid grid-cols-3 gap-2" role="group" aria-label="月份">
            <button v-for="month in 12" :key="month" type="button" :disabled="disabled || isMonthOutOfRange(Number(visibleMonth.slice(0, 4)), month)" class="min-h-10 rounded-ztx-sm text-ztx-body hover:bg-ztx-surface-warm ztx-focus-ring disabled:cursor-not-allowed disabled:text-ztx-disabled-text" :class="Number(visibleMonth.slice(5, 7)) === month ? 'bg-ztx-accent-soft font-semibold text-ztx-primary-strong' : 'text-ztx-text'" :aria-pressed="Number(visibleMonth.slice(5, 7)) === month" @click="selectMonth(month)">{{ month }} 月</button>
          </div>
        </div>
        <div v-else ref="calendarGrid" data-ztx-date-grid class="grid grid-cols-7 gap-1" role="group" aria-label="日期">
          <span
            v-for="weekday in ['一', '二', '三', '四', '五', '六', '日']"
            :key="weekday"
            class="grid h-10 place-items-center text-ztx-caption text-ztx-muted"
          >{{ weekday }}</span>
          <button
            v-for="item in calendarDates"
            :key="item.date"
            type="button"
            :data-date="item.date"
            :tabindex="item.date === activeDate ? 0 : -1"
            :aria-label="item.date"
            :aria-pressed="item.date === modelValue"
            :disabled="disabled || isOutOfRange(item.date)"
            :class="[
              'grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-body tabular-nums transition-colors ztx-focus-ring disabled:cursor-not-allowed disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100',
              item.inCurrentMonth ? 'text-ztx-text' : 'text-ztx-muted',
              item.date === modelValue ? 'bg-ztx-accent-soft font-semibold text-ztx-primary-strong hover:bg-ztx-accent-soft' : 'hover:bg-ztx-surface-warm',
              item.date === today && item.date !== modelValue ? 'ring-1 ring-inset ring-ztx-border-hover' : '',
            ]"
            @click="selectDate(item.date)"
          >{{ item.day }}</button>
        </div>
        <div v-if="$slots.shortcuts && !selectingMonthYear" class="mt-2 border-t border-ztx-border pt-2">
          <slot name="shortcuts" />
        </div>
        <div v-if="!selectingMonthYear" class="mt-3 flex items-center justify-start border-t border-ztx-border pt-2">
          <button
            type="button"
            class="min-h-10 rounded-ztx-sm px-2 text-ztx-caption text-ztx-primary-strong hover:bg-ztx-surface-warm ztx-focus-ring disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
            :disabled="disabled || isOutOfRange(today)"
            @click="selectToday"
          >今天</button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
@media (pointer: coarse) {
  .ztx-date-input {
    min-height: 40px;
    padding-inline-end: 3rem;
  }
}
</style>
