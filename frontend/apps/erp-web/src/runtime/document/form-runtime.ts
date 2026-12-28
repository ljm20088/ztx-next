import { computed, reactive, ref } from 'vue'
import type { RuntimeField } from './metadata'

type FormDocument = Record<string, unknown>
type FormLabels = Record<string, string>

export function useFormRuntimeState() {
  const document = reactive<FormDocument>({})
  const linkLabels = reactive<FormLabels>({})
  const linkDescriptions = reactive<FormLabels>({})
  const linkOptions = reactive<Record<string, unknown[]>>({})
  const fieldErrors = reactive<Record<string, string>>({})
  const invalidDateFields = reactive<Record<string, boolean>>({})
  const linkLoading = reactive<Record<string, boolean>>({})
  const savedSnapshot = ref('')

  function snapshot() {
    return JSON.stringify({ document, linkLabels, linkDescriptions })
  }

  const isDirty = computed(() =>
    savedSnapshot.value !== '' &&
    (savedSnapshot.value !== snapshot() || Object.keys(invalidDateFields).length > 0),
  )

  function saveSnapshot() {
    savedSnapshot.value = snapshot()
  }

  function setDateValidation(path: string, invalid: boolean) {
    if (invalid) invalidDateFields[path] = true
    else delete invalidDateFields[path]
  }

  function clearFieldError(path: string) {
    delete fieldErrors[path]
  }

  function setFieldErrors(errors: Array<{ field: string; message: string }>) {
    for (const item of errors) fieldErrors[item.field] = item.message
  }

  function clearFieldErrors() {
    Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
  }

  function clearFieldErrorsByPrefix(prefix: string) {
    Object.keys(fieldErrors).filter(key => key.startsWith(prefix)).forEach(key => delete fieldErrors[key])
  }

  function restoreSnapshot() {
    if (!savedSnapshot.value) return
    const saved = JSON.parse(savedSnapshot.value) as {
      document: FormDocument
      linkLabels: FormLabels
      linkDescriptions: FormLabels
    }
    Object.keys(document).forEach(key => { if (!(key in saved.document)) delete document[key] })
    Object.assign(document, saved.document)
    Object.keys(linkLabels).forEach(key => { if (!(key in saved.linkLabels)) delete linkLabels[key] })
    Object.assign(linkLabels, saved.linkLabels)
    Object.keys(linkDescriptions).forEach(key => { if (!(key in saved.linkDescriptions)) delete linkDescriptions[key] })
    Object.assign(linkDescriptions, saved.linkDescriptions)
  }

  function initializeDefaults(fields: RuntimeField[]) {
    Object.keys(document).forEach(key => delete document[key])
    Object.keys(linkLabels).forEach(key => delete linkLabels[key])
    Object.keys(linkDescriptions).forEach(key => delete linkDescriptions[key])
    Object.keys(linkOptions).forEach(key => delete linkOptions[key])
    Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
    Object.keys(invalidDateFields).forEach(key => delete invalidDateFields[key])
    Object.keys(linkLoading).forEach(key => { linkLoading[key] = false })
    for (const field of fields) {
      document[field.name] = field.defaultValue ?? (field.type === 'table' ? [] : '')
    }
    savedSnapshot.value = ''
  }

  return {
    document,
    linkLabels,
    linkDescriptions,
    linkOptions,
    fieldErrors,
    invalidDateFields,
    linkLoading,
    savedSnapshot,
    isDirty,
    snapshot,
    saveSnapshot,
    restoreSnapshot,
    initializeDefaults,
    setDateValidation,
    clearFieldError,
    setFieldErrors,
    clearFieldErrors,
    clearFieldErrorsByPrefix,
  }
}
