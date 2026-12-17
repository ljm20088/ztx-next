<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import {
  PopoverAnchor,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
} from 'reka-ui'
import {
  addIsoDateDays,
  addIsoDateMonths,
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
  placeholder: 'YYYY-MM-DD',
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
const selectingMonthYear = ref(false)
const draft = ref(props.modelValue)
const draftInvalid = ref(false)
const today = getLocalTodayIsoDate()
const activeDate = ref(isIsoDate(props.modelValue) ? props.modelValue : today)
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
    visibleMonth.value = value.slice(0, 7) + '-01'
    return
  }
  draftInvalid.value = true
}

function handleInput(event: Event) {
  updateDraft((event.target as HTMLInputElement).value)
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
    open.value = false
  }
  emit('enter')
}

function selectDate(value: string) {
  if (props.disabled || isOutOfRange(value)) return
  draft.value = value
  draftInvalid.value = false
  emit('update:modelValue', value)
  emit('valueChange', value)
  open.value = false
}

function toggleMonthYearPicker() {
  selectingMonthYear.value = !selectingMonthYear.value
}

function changePickerYear(amount: number) {
  const [year, month] = visibleMonth.value.split('-').map(Number)
  const nextYear = Math.min(9999, Math.max(1, year + amount))
  const target = `${nextYear}-${String(month).padStart(2, '0')}-01`
  const monthDelta = (nextYear - year) * 12
  activeDate.value = addIsoDateMonths(activeDate.value, monthDelta)
  visibleMonth.value = target
}

function selectMonth(month: number) {
  const [year] = visibleMonth.value.split('-').map(Number)
  const target = `${year}-${String(month).padStart(2, '0')}-01`
  const currentMonthIndex = Number(visibleMonth.value.slice(0, 4)) * 12 + Number(visibleMonth.value.slice(5, 7)) - 1
  const targetMonthIndex = year * 12 + month - 1
  activeDate.value = addIsoDateMonths(activeDate.value, targetMonthIndex - currentMonthIndex)
  visibleMonth.value = target
  selectingMonthYear.value = false
  focusActiveDate()
}

function changeMonth(amount: number) {
  const next = clampDate(addIsoDateMonths(activeDate.value, amount))
  activeDate.value = next
  visibleMonth.value = next.slice(0, 7) + '-01'
}

function focusActiveDate() {
  void nextTick(() => {
    const target = calendarGrid.value?.querySelector<HTMLButtonElement>(
      '[data-date="' + activeDate.value + '"]',
    )
    target?.focus()
  })
}

function moveActiveDate(days: number) {
  const next = addIsoDateDays(activeDate.value, days)
  if (isOutOfRange(next)) return
  activeDate.value = next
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
  if (!isOutOfRange(today)) selectDate(today)
}

function clearDate() {
  draft.value = ''
  draftInvalid.value = props.required
  emit('update:modelValue', '')
  emit('valueChange', '')
  open.value = false
}

watch(() => props.modelValue, value => {
  draft.value = value
  draftInvalid.value = false
  if (isIsoDate(value)) {
    activeDate.value = value
    visibleMonth.value = value.slice(0, 7) + '-01'
  }
})

watch(open, value => {
  if (!value) return
  activeDate.value = isIsoDate(props.modelValue) && !isOutOfRange(props.modelValue)
    ? props.modelValue
    : clampDate(today)
  visibleMonth.value = activeDate.value.slice(0, 7) + '-01'
  focusActiveDate()
})
</script>

<template>
  <PopoverRoot v-model:open="open" :modal="false">
    <PopoverAnchor as-child>
      <div data-ztx-date-control class="ztx-date-control relative flex w-full min-w-0 items-center">
        <input
          v-bind="$attrs"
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
          :disabled="disabled"
          :data-ztx-date-input="true"
          class="ztx-date-input h-ztx-control w-full min-w-0 rounded-ztx-sm border bg-ztx-surface ps-2.5 text-ztx-body tabular-nums text-ztx-text outline-none transition-[border-color,box-shadow] placeholder:text-ztx-muted disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
          :class="[effectiveInvalid ? 'border-ztx-danger' : 'border-ztx-border-strong', clearable && draft ? 'pe-24' : 'pe-12']"
          @input="handleInput"
          @change="validateDraft"
          @blur="validateDraft"
          @keydown.enter.prevent="commitDraft"
          @keydown.alt.down.prevent="open = true"
        >
        <div class="pointer-events-none absolute inset-y-0 end-0 flex items-center gap-0.5 px-1">
          <button
            v-if="clearable && draft"
            type="button"
            aria-label="清除日期"
            :disabled="disabled"
            class="ztx-date-action pointer-events-auto grid h-ztx-control w-10 shrink-0 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 disabled:cursor-not-allowed disabled:border-ztx-disabled-border disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-icon disabled:opacity-100"
            @click="clearDate"
          >
            <X :size="14" aria-hidden="true" />
          </button>
          <button
            type="button"
            :aria-label="'打开' + ariaLabel + '日历'"
            :aria-expanded="open"
            :disabled="disabled"
            class="ztx-date-action pointer-events-auto grid h-ztx-control w-10 shrink-0 place-items-center rounded-ztx-sm text-ztx-muted transition-colors hover:bg-ztx-surface-warm hover:text-ztx-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 disabled:cursor-not-allowed disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-icon disabled:opacity-100"
            @click="open = !open"
          >
            <CalendarDays :size="15" aria-hidden="true" />
          </button>
        </div>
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
        @keydown="onCalendarKeydown"
        class="z-[var(--ztx-layer-popover)] w-[20.5rem] max-w-[calc(100vw-1rem)] max-h-[var(--reka-popover-content-available-height)] overflow-y-auto rounded-ztx-md border border-ztx-border bg-ztx-surface p-3 text-ztx-text shadow-[var(--ztx-shadow-popover)] outline-none"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="上个月"
            class="grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
            @click="changeMonth(-1)"
          >
            <ChevronLeft :size="16" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="min-h-10 rounded-ztx-sm px-2 text-ztx-body font-semibold hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
            aria-label="选择月份和年份"
            :aria-expanded="selectingMonthYear"
            @click="toggleMonthYearPicker"
          >{{ monthLabel }}</button>
          <button
            type="button"
            aria-label="下个月"
            class="grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
            @click="changeMonth(1)"
          >
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
        </div>
        <div v-if="selectingMonthYear" data-ztx-month-year-picker class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <button type="button" aria-label="上一年" class="min-h-10 min-w-10 rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" @click="changePickerYear(-1)">‹</button>
            <strong aria-live="polite" class="text-ztx-body font-semibold">{{ visibleMonth.slice(0, 4) }} 年</strong>
            <button type="button" aria-label="下一年" class="min-h-10 min-w-10 rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" @click="changePickerYear(1)">›</button>
          </div>
          <div class="grid grid-cols-3 gap-2" role="group" aria-label="月份">
            <button v-for="month in 12" :key="month" type="button" class="min-h-10 rounded-ztx-sm text-ztx-body hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30" :class="Number(visibleMonth.slice(5, 7)) === month ? 'bg-ztx-accent-soft font-semibold text-ztx-primary-strong' : 'text-ztx-text'" :aria-pressed="Number(visibleMonth.slice(5, 7)) === month" @click="selectMonth(month)">{{ month }} 月</button>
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
              'grid min-h-10 min-w-10 place-items-center rounded-ztx-sm text-ztx-body tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/40 disabled:cursor-not-allowed disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100',
              item.inCurrentMonth ? 'text-ztx-text' : 'text-ztx-muted',
              item.date === modelValue ? 'bg-ztx-primary font-semibold text-ztx-on-primary hover:bg-ztx-primary-hover' : 'hover:bg-ztx-surface-warm',
              item.date === today && item.date !== modelValue ? 'ring-1 ring-inset ring-ztx-border-hover' : '',
            ]"
            @click="selectDate(item.date)"
          >{{ item.day }}</button>
        </div>
        <div v-if="$slots.shortcuts && !selectingMonthYear" class="mt-2 border-t border-ztx-border pt-2">
          <slot name="shortcuts" />
        </div>
        <div v-if="!selectingMonthYear" class="mt-3 flex items-center justify-between border-t border-ztx-border pt-2">
          <button
            type="button"
            class="min-h-10 rounded-ztx-sm px-2 text-ztx-caption text-ztx-primary-strong hover:bg-ztx-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 disabled:bg-ztx-disabled-bg disabled:text-ztx-disabled-text disabled:opacity-100"
            :disabled="disabled || isOutOfRange(today)"
            @click="selectToday"
          >今天</button>
          <button
            type="button"
            class="min-h-10 rounded-ztx-sm px-2 text-ztx-caption text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
            :disabled="disabled"
            @click="clearDate"
          >清除</button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
@media (pointer: coarse) {
  .ztx-date-input,
  .ztx-date-action {
    min-height: 40px;
  }
}
.ztx-date-input:focus-visible:not([aria-invalid="true"]) {
  border-color: var(--ztx-primary);
  box-shadow: 0 0 0 2px var(--ztx-focus-ring);
}
.ztx-date-input[aria-invalid="true"] {
  border-color: var(--ztx-danger);
}
.ztx-date-input[aria-invalid="true"]:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-danger) 18%, transparent);
}
</style>
