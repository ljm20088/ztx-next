<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ZAlert, ZButton, ZDatePicker, ZDialog, ZFormField, ZInput, ZInputNumber, ZSelect, type ZLinkOption } from '@ztx/ui'
import { formatApiError } from '../../../shared/api'
import type { DocumentCreateResult, DocumentDataSource, DocumentRecord } from '../document-client'
import { normalizeMetadata, numberInputStep, type RuntimeDefinition, type RuntimeField } from '../metadata'
import { getFieldOptionOptions, loadFieldOptionDictionaries } from '../option-dictionaries'

const props = defineProps<{
  open: boolean
  target: string
  dataSource: DocumentDataSource
  dictionaryScopeKey: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  select: [option: ZLinkOption]
}>()

const definition = ref<RuntimeDefinition | null>(null)
const values = ref<Record<string, unknown>>({})
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const fieldErrors = ref<Record<string, string>>({})
let generation = 0

const fields = computed(() => {
  const allowed = new Set(definition.value?.quickEntryFields ?? [])
  return (definition.value?.fields ?? []).filter(field =>
    allowed.has(field.name) &&
    !field.createReadOnly &&
    ['input', 'select', 'date', 'money', 'quantity', 'decimal'].includes(field.type),
  )
})
const canSubmit = computed(() =>
  !!definition.value?.canCreate && fields.value.length > 0 && !loading.value && !saving.value,
)

async function load() {
  const current = ++generation
  definition.value = null
  values.value = {}
  error.value = ''
  fieldErrors.value = {}
  loading.value = true
  try {
    const result = await props.dataSource.getMetadata(props.target)
    if (current !== generation || !props.open) return
    const normalized = normalizeMetadata(result.metadata)
    definition.value = normalized
    await loadFieldOptionDictionaries(normalized.fields, props.dataSource.dictionaries)
    if (current !== generation || !props.open) return
    values.value = Object.fromEntries(fields.value.map(field => [
      field.name,
      field.defaultValue ?? (field.type === 'select' ? '' : ''),
    ]))
    if (!normalized.canCreate) error.value = '当前用户没有创建此类档案的权限'
    else if (fields.value.length === 0) error.value = '此档案尚未配置可快速填写的字段'
  } catch (cause) {
    if (current === generation && props.open) error.value = formatApiError(cause)
  } finally {
    if (current === generation) loading.value = false
  }
}

watch(() => [props.open, props.target] as const, ([open]) => {
  if (open) void load()
  else {
    generation++
    loading.value = false
    saving.value = false
  }
}, { immediate: true })

function setValue(field: RuntimeField, value: unknown) {
  values.value = { ...values.value, [field.name]: value }
  if (String(value ?? '').trim()) {
    const nextErrors = { ...fieldErrors.value }
    delete nextErrors[field.name]
    fieldErrors.value = nextErrors
  }
}

function validateRequiredFields() {
  const nextErrors: Record<string, string> = {}
  for (const field of fields.value) {
    if (field.required && !String(values.value[field.name] ?? '').trim()) {
      nextErrors[field.name] = '此字段为必填项'
    }
  }
  fieldErrors.value = nextErrors
  return Object.keys(nextErrors).length === 0
}

function createResultRecord(result: DocumentRecord | DocumentCreateResult): DocumentRecord {
  return (result as DocumentCreateResult).kind === 'created'
    ? (result as DocumentCreateResult).record
    : result as DocumentRecord
}

async function submit() {
  if (!canSubmit.value || !definition.value) return
  if (!validateRequiredFields()) return
  saving.value = true
  error.value = ''
  try {
    const payload = Object.fromEntries(fields.value.map(field => [field.name, values.value[field.name]]))
    const result = await props.dataSource.create(props.target, payload)
    const record = createResultRecord(result)
    if (!record.id) throw new Error('创建成功，但服务端未返回档案 ID')
    const displayField = definition.value.displayField
    const label = String((displayField ? record[displayField] : undefined) ?? record.label ?? record.name ?? record.id)
    const identifier = definition.value.identifierField
      ? String(record[definition.value.identifierField] ?? '')
      : ''
    emit('select', { id: record.id, label, description: identifier || undefined })
    emit('update:open', false)
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ZDialog
    :open="open"
    :title="'新建' + (definition?.label || '关联档案')"
    description="创建成功后将自动关联到当前单据。"
    size="md"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex min-h-0 flex-col gap-3">
      <ZAlert v-if="error" tone="error">{{ error }}</ZAlert>
      <p v-if="loading" class="py-4 text-center text-ztx-body text-ztx-muted" role="status">正在加载档案字段…</p>
      <template v-else>
        <ZFormField
          v-for="field in fields"
          :key="field.name"
          :label="field.label || field.name"
          :field-id="'quick-entry-' + field.name"
          :required="field.required"
          :error="fieldErrors[field.name]"
        >
          <ZSelect
            v-if="field.type === 'select'"
            layer="dialog"
            :id="'quick-entry-' + field.name"
            :model-value="String(values[field.name] ?? '')"
            :options="[{ value: '', label: '请选择' }, ...getFieldOptionOptions(field.dictionary, field.options ?? [], {}, dictionaryScopeKey)]"
            :aria-label="field.label || field.name"
            :disabled="saving"
            @update:model-value="setValue(field, $event)"
          />
          <ZDatePicker
            v-else-if="field.type === 'date'"
            :id="'quick-entry-' + field.name"
            :model-value="String(values[field.name] ?? '')"
            :aria-label="field.label || field.name"
            :disabled="saving"
            @update:model-value="setValue(field, $event)"
          />
          <ZInputNumber
            v-else-if="['money', 'quantity', 'decimal'].includes(field.type)"
            :id="'quick-entry-' + field.name"
            :model-value="String(values[field.name] ?? '')"
            :step="numberInputStep(field)"
            :min="field.min"
            :max="field.max"
            :aria-label="field.label || field.name"
            :disabled="saving"
            @update:model-value="setValue(field, $event)"
          />
          <ZInput
            v-else
            :id="'quick-entry-' + field.name"
            :model-value="String(values[field.name] ?? '')"
            :placeholder="field.placeholder"
            :aria-label="field.label || field.name"
            :disabled="saving"
            @update:model-value="setValue(field, $event)"
          />
        </ZFormField>
      </template>
    </div>
    <template #footer>
      <ZButton variant="secondary" :disabled="saving" @click="emit('update:open', false)">取消</ZButton>
      <ZButton :disabled="!canSubmit" @click="submit">{{ saving ? '创建中…' : '创建并关联' }}</ZButton>
    </template>
  </ZDialog>
</template>
