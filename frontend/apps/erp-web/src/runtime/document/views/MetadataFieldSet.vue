<script setup lang="ts">
import { computed } from 'vue'
import {
  ZDatePicker,
  ZFormField,
  ZInput,
  ZInputNumber,
  ZLinkSelect,
  ZSelect,
  type ZLinkOption,
} from '@ztx/ui'
import { normalizeMetadata, numberInputStep, type RuntimeField } from '../metadata'
import { getFieldOptionOptions } from '../option-dictionaries'
import MetadataFormSection from './MetadataFormSection.vue'
import './form-layout.css'

const props = withDefaults(defineProps<{
  metadata: Record<string, unknown>
  modelValue: Record<string, unknown>
  disabled?: boolean
  errors?: Record<string, string>
  linkOptions?: Record<string, ZLinkOption[]>
  linkLabels?: Record<string, string>
  linkLoading?: Record<string, boolean>
}>(), {
  disabled: false,
  errors: () => ({}),
  linkOptions: () => ({}),
  linkLabels: () => ({}),
  linkLoading: () => ({}),
})

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown>]
  'link-search': [field: RuntimeField, query: string]
  'link-select': [field: RuntimeField, option: ZLinkOption]
}>()

const definition = computed(() => normalizeMetadata(props.metadata))
const sections = computed(() => definition.value.form.sections.map(section => ({
  ...section,
  fields: [...section.fields, ...section.moreFields]
    .map(name => definition.value.fields.find(field => field.name === name))
    .filter((field): field is RuntimeField => !!field && field.type !== 'table'),
})))

function fieldValue(field: RuntimeField): string {
  const value = props.modelValue[field.name]
  return value === null || value === undefined ? '' : String(value)
}

function updateField(name: string, value: string) {
  emit('update:modelValue', { ...props.modelValue, [name]: value })
}

function selectOptions(field: RuntimeField) {
  return getFieldOptionOptions(field.dictionary, field.options ?? [], { includeDisabled: true })
}

function fieldError(field: RuntimeField) {
  return props.errors[field.name] ?? ''
}
</script>

<template>
  <div class="metadata-field-set flex min-w-0 flex-col gap-4">
    <MetadataFormSection
      v-for="(section, sectionIndex) in sections"
      :key="section.label"
      :label="section.label"
    >
      <template v-if="sectionIndex === 0" #actions>
        <slot name="actions" />
      </template>
      <div data-testid="form-field-grid" class="form-field-grid grid min-w-0">
        <div
          v-for="field in section.fields"
          :key="field.name"
          class="contents"
          :data-field-name="field.name"
        >
          <ZFormField
            :label="field.label || field.name"
            :field-id="'metadata-command-' + field.name"
            :required="field.required"
            :error="fieldError(field)"
          >
            <ZDatePicker
              v-if="field.type === 'date'"
              :id="'metadata-command-' + field.name"
              :model-value="fieldValue(field)"
              :min="field.min"
              :max="field.max"
              :required="field.required"
              :disabled="disabled || field.readOnly"
              :invalid="!!fieldError(field)"
              :placeholder="field.placeholder"
              :aria-label="field.label || field.name"
              @update:model-value="updateField(field.name, $event)"
            />
            <ZSelect
              v-else-if="field.type === 'select'"
              :id="'metadata-command-' + field.name"
              :model-value="fieldValue(field)"
              :options="selectOptions(field)"
              :required="field.required"
              :disabled="disabled || field.readOnly"
              :invalid="!!fieldError(field)"
              :placeholder="field.placeholder || '请选择'"
              :aria-label="field.label || field.name"
              trigger-class="w-full"
              @update:model-value="updateField(field.name, $event)"
            />
            <ZLinkSelect
              v-else-if="field.type === 'link' && field.target"
              :model-value="fieldValue(field)"
              :display-value="linkLabels[field.name] ?? ''"
              :options="linkOptions[field.name] ?? []"
              :loading="linkLoading[field.name] ?? false"
              :required="field.required"
              :disabled="disabled || field.readOnly"
              :invalid="!!fieldError(field)"
              :placeholder="field.placeholder || '搜索并选择'"
              :aria-label="field.label || field.name"
              @update:model-value="updateField(field.name, $event)"
              @search="emit('link-search', field, $event)"
              @select="emit('link-select', field, $event)"
            />
            <ZInputNumber
              v-else-if="['money', 'quantity', 'decimal'].includes(field.type)"
              :model-value="fieldValue(field)"
              :precision="field.precision ?? (field.type === 'money' ? 2 : undefined)"
              :min="field.min"
              :max="field.max"
              :step="numberInputStep(field)"
              :show-stepper="field.showStepper"
              :disabled="disabled"
              :readonly="field.readOnly"
              :invalid="!!fieldError(field)"
              :required="field.required"
              :aria-label="field.label || field.name"
              @update:model-value="updateField(field.name, $event)"
            />
            <ZInput
              v-else
              :id="'metadata-command-' + field.name"
              :model-value="fieldValue(field)"
              :type="field.type === 'input' ? 'text' : field.type"
              :required="field.required"
              :minlength="field.minLength"
              :maxlength="field.maxLength"
              :pattern="field.pattern"
              :min="field.type === 'input' ? undefined : field.min"
              :max="field.type === 'input' ? undefined : field.max"
              :placeholder="field.placeholder"
              :disabled="disabled"
              :readonly="field.readOnly"
              :invalid="!!fieldError(field)"
              :aria-label="field.label || field.name"
              @update:model-value="updateField(field.name, $event)"
            />
          </ZFormField>
        </div>
      </div>
      <template #footer>
        <slot v-if="sectionIndex === sections.length - 1" name="footer" />
      </template>
    </MetadataFormSection>
  </div>
</template>
