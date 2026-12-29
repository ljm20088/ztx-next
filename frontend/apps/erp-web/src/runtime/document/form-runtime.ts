import { computed, reactive, ref, watch } from 'vue'
import type { DocumentDataSource, LinkFetchContext } from './document-client'
import { createDetailRowKey, FormRequestLifecycle, type FormRequestToken } from './form-request-lifecycle'
import type { RuntimeField } from './metadata'

type FormDocument = Record<string, unknown>
type FormLabels = Record<string, string>
type FetchMapping = { name: string; readOnly?: boolean }

export function isRuntimeFieldReadOnly(field: Pick<RuntimeField, 'readOnly' | 'readOnlyAfterCreate'>, isExisting: boolean) {
  return field.readOnly === true || (isExisting && field.readOnlyAfterCreate === true)
}

export type FormRuntimeOptions = {
  getDataSource: () => DocumentDataSource
  getDoctype: () => string
  onError?: (cause: unknown) => void
}

export function useFormRuntime(options: FormRuntimeOptions) {
  const document = reactive<FormDocument>({})
  const linkLabels = reactive<FormLabels>({})
  const linkDescriptions = reactive<FormLabels>({})
  const linkOptions = reactive<Record<string, unknown[]>>({})
  const fieldErrors = reactive<Record<string, string>>({})
  const invalidDateFields = reactive<Record<string, boolean>>({})
  const linkLoading = reactive<Record<string, boolean>>({})
  const savedSnapshot = ref('')
  const requests = new FormRequestLifecycle()
  const getDetailRowKey = createDetailRowKey()
  const manualGenerations = new WeakMap<FormDocument, Map<string, number>>()
  const automaticValues = new Map<string, { record: FormDocument; values: Map<string, unknown> }>()
  const activeLinkSearches = new Map<string, { target: string; field: RuntimeField; sourceField: string; record: FormDocument; query: string; contextFingerprint: string }>()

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

  function beginDocument() {
    automaticValues.clear()
    activeLinkSearches.clear()
    return requests.beginDocument()
  }

  async function searchLink(
    target: string,
    key: string,
    query: string,
    field: RuntimeField,
    sourceField: string,
    record: FormDocument,
  ) {
    if (!target) return
    const filters = field.filters ?? {}
    const hasFilters = Object.keys(filters).length > 0
    const dependencies = [...new Set(Object.values(filters)
      .flatMap(filter => typeof filter === 'object' && filter !== null && 'field' in filter ? [filter.field] : []))]
    const sourceValues = Object.fromEntries(dependencies.map(name => [name, record[name] ?? null]))
    const context = hasFilters ? {
      sourceDoctype: options.getDoctype(),
      sourceField,
      sourceValues,
    } : undefined
    if (hasFilters && dependencies.length) {
      activeLinkSearches.set(key, { target, field, sourceField, record, query, contextFingerprint: JSON.stringify(sourceValues) })
    } else {
      activeLinkSearches.delete(key)
    }
    const token = requests.begin('link-search:' + key)
    linkLoading[key] = true
    try {
      const result = await options.getDataSource().searchReferences(target, query, 20, context)
      if (requests.isCurrent(token)) linkOptions[key] = result.items
    } catch (cause) {
      if (requests.isCurrent(token)) options.onError?.(cause)
    } finally {
      if (requests.isCurrent(token)) linkLoading[key] = false
    }
  }

  // 动态过滤依赖变化时，仅刷新仍处于搜索状态的 Link；请求代次由 Runtime 统一管理。
  watch(() => JSON.stringify(document), () => {
    for (const [key, search] of activeLinkSearches) {
      const dependencies = [...new Set(Object.values(search.field.filters ?? {})
        .flatMap(filter => typeof filter === 'object' && filter !== null && 'field' in filter ? [filter.field] : []))]
      const sourceValues = Object.fromEntries(dependencies.map(name => [name, search.record[name] ?? null]))
      const fingerprint = JSON.stringify(sourceValues)
      if (fingerprint === search.contextFingerprint) continue
      search.contextFingerprint = fingerprint
      void searchLink(search.target, key, search.query, search.field, search.sourceField, search.record)
    }
  })

  function beginLinkSearch(key: string) {
    return requests.begin('link-search:' + key)
  }

  function isRequestCurrent(token: FormRequestToken) {
    return requests.isCurrent(token)
  }

  function invalidateLinkSearchPrefix(prefix: string) {
    requests.invalidatePrefix('link-search:' + prefix)
    for (const key of activeLinkSearches.keys()) {
      if (key.startsWith(prefix)) activeLinkSearches.delete(key)
    }
  }

  function invalidateFetchFromPrefix(prefix: string) {
    requests.invalidatePrefix('fetch-from:' + prefix)
    for (const key of automaticValues.keys()) {
      if (key.startsWith(prefix)) automaticValues.delete(key)
    }
  }

  function manualGeneration(record: FormDocument, fieldName: string) {
    return manualGenerations.get(record)?.get(fieldName) ?? 0
  }

  function markManual(record: FormDocument, fieldName: string) {
    const generations = manualGenerations.get(record) ?? new Map<string, number>()
    generations.set(fieldName, manualGeneration(record, fieldName) + 1)
    manualGenerations.set(record, generations)
    for (const [key, state] of automaticValues) {
      if (state.record !== record || !state.values.has(fieldName)) continue
      state.values.delete(fieldName)
      if (state.values.size === 0) automaticValues.delete(key)
    }
  }

  function sameValue(current: unknown, fetched: unknown) {
    if (current == null || fetched == null) return current === fetched
    if (typeof current === 'number' || typeof fetched === 'number') {
      const currentNumber = Number(current)
      const fetchedNumber = Number(fetched)
      return Number.isFinite(currentNumber) && Number.isFinite(fetchedNumber) && currentNumber === fetchedNumber
    }
    return String(current) === String(fetched)
  }

  function empty(value: unknown) {
    return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
  }

  function clearAutomatic(key: string, record: FormDocument) {
    requests.invalidate('fetch-from:' + key)
    const state = automaticValues.get(key)
    if (!state || state.record !== record) {
      automaticValues.delete(key)
      return
    }
    for (const [fieldName, fetchedValue] of state.values) {
      if (sameValue(record[fieldName], fetchedValue)) record[fieldName] = ''
    }
    automaticValues.delete(key)
  }

  function fetchContext(field: RuntimeField, sourceFieldPath: string, record: FormDocument): LinkFetchContext {
    const dependencies = [...new Set(Object.values(field.filters ?? {})
      .flatMap(filter => typeof filter === 'object' && filter !== null && 'field' in filter ? [filter.field] : []))]
    return {
      sourceDoctype: options.getDoctype(),
      sourceField: sourceFieldPath,
      sourceValues: Object.fromEntries(dependencies.map(name => [name, record[name] ?? null])),
    }
  }

  async function fetchFromLink(
    field: RuntimeField,
    sourceFieldPath: string,
    trackingKey: string,
    record: FormDocument,
    scopeFields: RuntimeField[],
    linkValue: string,
  ) {
    const mappings: FetchMapping[] = scopeFields
      .filter(candidate => candidate.fetchFrom?.linkField === field.name)
      .map(candidate => ({ name: candidate.name, readOnly: candidate.readOnly }))
    if (!field.target || mappings.length === 0) return

    const token = requests.begin('fetch-from:' + trackingKey)
    const manualAtStart = new Map(mappings.map(mapping => [
      mapping.name,
      manualGeneration(record, mapping.name),
    ]))
    try {
      const result = await options.getDataSource().fetchReferenceValues(
        field.target,
        linkValue,
        fetchContext(field, sourceFieldPath, record),
      )
      if (!requests.isCurrent(token) || String(record[field.name] ?? '') !== linkValue) return

      const previous = automaticValues.get(trackingKey)
      const nextValues = new Map(previous?.record === record ? previous.values : [])
      for (const mapping of mappings) {
        if (mapping.readOnly || manualGeneration(record, mapping.name) !== manualAtStart.get(mapping.name)) continue
        const currentValue = record[mapping.name]
        const previousAutomaticValue = previous?.record === record &&
          previous.values.has(mapping.name) &&
          sameValue(currentValue, previous.values.get(mapping.name))
        if (!empty(currentValue) && !previousAutomaticValue) {
          nextValues.delete(mapping.name)
          continue
        }
        const fetchedValue = result.values[mapping.name] ?? ''
        record[mapping.name] = fetchedValue
        nextValues.set(mapping.name, fetchedValue)
      }
      if (nextValues.size > 0) automaticValues.set(trackingKey, { record, values: nextValues })
      else automaticValues.delete(trackingKey)
    } catch (cause) {
      if (requests.isCurrent(token)) options.onError?.(cause)
    }
  }

  function detailRowKey(row: FormDocument) {
    return getDetailRowKey(row)
  }

  function addDetailRow(field: RuntimeField) {
    if (field.type !== 'table') return undefined
    const row: FormDocument = {}
    for (const child of field.childFields ?? []) row[child.name] = child.defaultValue ?? ''
    if (!Array.isArray(document[field.name])) document[field.name] = []
    const rows = document[field.name] as FormDocument[]
    rows.push(row)
    getDetailRowKey(row)
    return row
  }

  function removeDetailRow(field: RuntimeField, rowIndex: number) {
    const value = document[field.name]
    if (!Array.isArray(value)) return
    const rows = value as FormDocument[]
    const removed = rows[rowIndex]
    if (!removed) return
    const rowPrefix = field.name + '.' + getDetailRowKey(removed) + '.'
    rows.splice(rowIndex, 1)
    invalidateFetchFromPrefix(rowPrefix)
    invalidateLinkSearchPrefix(rowPrefix)
    for (const state of [linkOptions, linkLoading, linkLabels, linkDescriptions]) {
      for (const key of Object.keys(state)) if (key.startsWith(rowPrefix)) delete state[key]
    }
    clearFieldErrorsByPrefix(field.name + '[')
    Object.keys(invalidDateFields).filter(key => key.startsWith(field.name + '[')).forEach(key => delete invalidDateFields[key])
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
    document, linkLabels, linkDescriptions, linkOptions, fieldErrors, invalidDateFields,
    linkLoading, savedSnapshot, isDirty, snapshot, saveSnapshot, restoreSnapshot,
    initializeDefaults, detailRowKey, addDetailRow, removeDetailRow, setDateValidation, clearFieldError, setFieldErrors,
    clearFieldErrors, clearFieldErrorsByPrefix, beginDocument, beginLinkSearch,
    isRequestCurrent, searchLink, invalidateLinkSearchPrefix, invalidateFetchFromPrefix,
    markManual, clearAutomatic, fetchFromLink,
  }
}
