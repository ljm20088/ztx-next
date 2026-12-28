<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router'
import { ZAlert, ZButton, ZDatePicker, ZFormField, ZInput, ZInputNumber, ZLinkSelect, ZSelect, type ZLinkOption } from '@ztx/ui'
import { ApiRequestError, formatApiError } from '../../../shared/api'
import { useWorkspaceStore } from '../../../shell/workspace/workspace'
import { documentClient, type DocumentCreateResult, type DocumentDataSource, type DocumentNumberRule, type DocumentRecord, type OneTimeCredential } from '../document-client'
import { normalizeMetadata, numberInputStep, type RuntimeDefinition, type RuntimeField } from '../metadata'
import { calculatedFieldValue } from '../field-calculation'
import { FormRequestLifecycle } from '../form-request-lifecycle'
import { getFieldOptionOptions, invalidateOptionDictionaries, loadFieldOptionDictionaries } from '../option-dictionaries'
import { confirmAction, notify } from '../../../shared/overlays'

type DocumentData = Record<string, unknown>
const props = withDefaults(defineProps<{
  doctype?: string
  dataSource?: DocumentDataSource
  documentRouteBase?: string
  allowDelete?: boolean
}>(), {
  allowDelete: true,
})
const documentSource = computed(() => props.dataSource ?? documentClient)
const dictionarySource = computed(() => documentSource.value.dictionaries)
const dictionaryScopeKey = computed(() => dictionarySource.value.scopeKey)
const documentRouteBase = computed(() => props.documentRouteBase ?? '')
type FormLayoutItem = { field: RuntimeField; isMore?: boolean }
type FormSection = {
  key: string
  label: string
  fields: RuntimeField[]
  moreFields: RuntimeField[]
  layoutItems: FormLayoutItem[]
}
const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const definition = ref<RuntimeDefinition | null>(null)
const numberRule = ref<DocumentNumberRule | null>(null)
const oneTimeCredential = ref<OneTimeCredential | null>(null)
const document = reactive<DocumentData>({})
const linkOptions = reactive<Record<string, ZLinkOption[]>>({})
const linkLabels = reactive<Record<string, string>>({})
const linkDescriptions = reactive<Record<string, string>>({})
const linkLoading = reactive<Record<string, boolean>>({})
const fieldErrors = reactive<Record<string, string>>({})
const invalidDateFields = reactive<Record<string, boolean>>({})
const busy = ref(false)
const writePending = ref(false)
const isEditing = ref(true)
const error = ref('')
const message = ref('')
const conflict = ref(false)
const savedSnapshot = ref('')
let loadGeneration = 0
// 每个 KeepAlive 实例绑定自己的标签路径，避免停用实例在切换路由时污染其他标签的 dirty 状态。
let tabPath = route.path
const linkRequests = new FormRequestLifecycle()
const detailRowKeys = new WeakMap<DocumentData, string>()
let nextDetailRowKey = 0
type ActiveLinkSearch = {
  target: string
  field: RuntimeField
  sourceField: string
  source: DocumentData
  query: string
  contextFingerprint: string
}
const activeLinkSearches = new Map<string, ActiveLinkSearch>()
type AutoFetchedState = { record: DocumentData; values: Map<string, unknown> }
const autoFetchedValues = new Map<string, AutoFetchedState>()
const fetchRequestGeneration: Record<string, number> = {}
const manualFetchFieldGenerations = new WeakMap<DocumentData, Map<string, number>>()
const currentSnapshot = computed(() => JSON.stringify({ document, linkLabels, linkDescriptions }))
const isDirty = computed(() => savedSnapshot.value !== '' && (savedSnapshot.value !== currentSnapshot.value || Object.keys(invalidDateFields).length > 0))
const doctype = computed(() => props.doctype || String(route.params.doctype ?? ''))
const documentId = computed(() => route.params.id ? String(route.params.id) : '')
const status = computed(() => {
  const field = definition.value?.form.statusField
  return field ? String(document[field] ?? '') : ''
})
const numberField = computed(() => definition.value?.fields.find(field => field.name === numberRule.value?.numberField) ?? definition.value?.fields.find(field => field.name === definition.value?.identifierField) ?? definition.value?.fields.find(field => field.unique))
const displayNumber = computed(() => {
  const field = numberField.value
  return field ? String(document[field.name] ?? '') : ''
})
function documentTabTitle(documentLabel: string, record: DocumentData, fallbackId: string) {
  const fieldName = numberRule.value?.numberField ?? definition.value?.identifierField ?? numberField.value?.name
  const documentNumber = fieldName ? String(record[fieldName] ?? '') : ''
  if (numberRule.value?.mode === 'AUTO' && documentNumber) return `${documentNumber}属性`
  const identifier = documentNumber || fallbackId
  return `${documentLabel} · ${identifier.slice(0, 24)}`
}
const statusAllowsEditing = computed(() =>
  !definition.value?.form.statusField ||
  definition.value.form.editableValues.includes(status.value),
)
const editable = computed(() => statusAllowsEditing.value && isEditing.value)
const expandedMoreSections = reactive<Record<string, boolean>>({})
const formSections = computed<FormSection[]>(() => {
  if (!definition.value) return []
  const sections = definition.value.form.sections.length
    ? definition.value.form.sections
    : [{ label: '基本信息', fields: definition.value.form.fields, moreFields: [] }]
  return sections.map((section, sectionIndex) => {
    const fieldByName = new Map(definition.value!.fields.map(field => [field.name, field]))
    const resolveFields = (names: string[]) => names
      .map(name => fieldByName.get(name))
      .filter((field): field is RuntimeField => !!field)
    const fields = resolveFields(section.fields)
    const moreFields = resolveFields(section.moreFields)
    const layoutItems: FormLayoutItem[] = [
      ...fields.map(field => ({ field })),
      ...moreFields.map(field => ({ field, isMore: true })),
    ]
    return {
      key: String(sectionIndex) + ':' + section.label,
      label: section.label,
      fields,
      moreFields,
      layoutItems,
    }
  })
})
function moreFieldsExpanded(section: FormSection) {
  return expandedMoreSections[section.key] === true
}
function toggleMoreFields(section: FormSection) {
  expandedMoreSections[section.key] = !moreFieldsExpanded(section)
  void nextTick(refreshFormFieldGridLabelWidths)
}
const calculatedDocumentFields = computed(() =>
  (definition.value?.fields ?? []).filter(field => field.calculation?.operation === 'sum'),
)

type DetailTableScrollState = { hasOverflow: boolean; canScrollLeft: boolean; canScrollRight: boolean }
const detailTableScrollStates = reactive<Record<string, DetailTableScrollState>>({})
const detailTableScrollElements = new Map<string, HTMLElement>()
const detailTableResizeObservers = new Map<string, ResizeObserver>()
const detailTableRefCallbacks = new Map<string, (element: unknown) => void>()

function updateDetailTableScrollState(fieldName: string) {
  const element = detailTableScrollElements.get(fieldName)
  if (!element) return
  const maxScrollLeft = Math.max(0, element.scrollWidth - element.clientWidth)
  const nextState = {
    hasOverflow: maxScrollLeft > 1,
    canScrollLeft: element.scrollLeft > 1,
    canScrollRight: element.scrollLeft < maxScrollLeft - 1,
  }
  const currentState = detailTableScrollStates[fieldName]
  if (
    currentState &&
    currentState.hasOverflow === nextState.hasOverflow &&
    currentState.canScrollLeft === nextState.canScrollLeft &&
    currentState.canScrollRight === nextState.canScrollRight
  ) return
  detailTableScrollStates[fieldName] = nextState
}

function setDetailTableScrollElement(fieldName: string, element: HTMLElement | null) {
  const previous = detailTableScrollElements.get(fieldName)
  if (previous === element) return
  detailTableResizeObservers.get(fieldName)?.disconnect()
  detailTableResizeObservers.delete(fieldName)
  if (!element) {
    detailTableScrollElements.delete(fieldName)
    delete detailTableScrollStates[fieldName]
    return
  }
  detailTableScrollElements.set(fieldName, element)
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => updateDetailTableScrollState(fieldName))
    observer.observe(element)
    const table = element.querySelector('table')
    if (table) observer.observe(table)
    detailTableResizeObservers.set(fieldName, observer)
  }
  updateDetailTableScrollState(fieldName)
}

function detailTableScrollRef(fieldName: string) {
  let callback = detailTableRefCallbacks.get(fieldName)
  if (!callback) {
    callback = element => setDetailTableScrollElement(
      fieldName,
      element instanceof HTMLElement ? element : null,
    )
    detailTableRefCallbacks.set(fieldName, callback)
  }
  return callback
}

function detailTableRegionLabel(field: RuntimeField) {
  const label = field.label || field.name
  return label + '明细表格' + (detailTableScrollStates[field.name]?.hasOverflow ? '，可横向滚动查看全部字段' : '')
}

const formFieldGridElements = new Map<string, HTMLElement>()
const formFieldGridResizeObservers = new Map<string, ResizeObserver>()
const formFieldGridRefCallbacks = new Map<string, (element: unknown) => void>()

function measureFormFieldLabelWidth(label: HTMLElement) {
  const measurement = label.cloneNode(true) as HTMLElement
  measurement.style.position = 'fixed'
  measurement.style.left = '-10000px'
  measurement.style.top = '0'
  measurement.style.width = 'max-content'
  measurement.style.maxWidth = 'none'
  measurement.style.flex = 'none'
  measurement.style.whiteSpace = 'nowrap'
  measurement.style.visibility = 'hidden'
  measurement.style.pointerEvents = 'none'
  window.document.body.append(measurement)
  const width = measurement.getBoundingClientRect().width
  measurement.remove()
  return Math.ceil(width)
}

function updateFormFieldGridLabelWidths(grid: HTMLElement) {
  const maximumLabelWidths = new Map<number, number>()
  const entries: Array<{ wrapper: HTMLElement; columnLeft: number }> = []

  for (const wrapper of Array.from(grid.children)) {
    if (!(wrapper instanceof HTMLElement) || !wrapper.hasAttribute('data-field-name')) continue
    if (getComputedStyle(wrapper).display === 'none') continue

    const field = wrapper.querySelector<HTMLElement>('[data-form-field-item]')
    if (!field) continue
    if (field.classList.contains('col-span-full')) {
      wrapper.style.removeProperty('--form-field-label-width')
      continue
    }

    const label = field.querySelector<HTMLElement>('.ztx-form-field__label')
    if (!label) continue
    const columnLeft = Math.round(field.getBoundingClientRect().left)
    entries.push({ wrapper, columnLeft })
    maximumLabelWidths.set(
      columnLeft,
      Math.max(maximumLabelWidths.get(columnLeft) ?? 0, measureFormFieldLabelWidth(label)),
    )
  }

  for (const entry of entries) {
    const width = maximumLabelWidths.get(entry.columnLeft) ?? 0
    const value = width + 'px'
    if (entry.wrapper.style.getPropertyValue('--form-field-label-width') !== value) {
      entry.wrapper.style.setProperty('--form-field-label-width', value)
    }
  }
}

function setFormFieldGridElement(sectionKey: string, element: HTMLElement | null) {
  const previous = formFieldGridElements.get(sectionKey)
  if (previous === element) return
  formFieldGridResizeObservers.get(sectionKey)?.disconnect()
  formFieldGridResizeObservers.delete(sectionKey)
  if (!element) {
    formFieldGridElements.delete(sectionKey)
    return
  }
  formFieldGridElements.set(sectionKey, element)
  updateFormFieldGridLabelWidths(element)
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => updateFormFieldGridLabelWidths(element))
    observer.observe(element)
    formFieldGridResizeObservers.set(sectionKey, observer)
  }
}

function formFieldGridRef(sectionKey: string) {
  let callback = formFieldGridRefCallbacks.get(sectionKey)
  if (!callback) {
    callback = element => setFormFieldGridElement(
      sectionKey,
      element instanceof HTMLElement ? element : null,
    )
    formFieldGridRefCallbacks.set(sectionKey, callback)
  }
  return callback
}

function refreshFormFieldGridLabelWidths() {
  for (const grid of formFieldGridElements.values()) updateFormFieldGridLabelWidths(grid)
}

onMounted(() => window.addEventListener('resize', refreshFormFieldGridLabelWidths))

onBeforeUnmount(() => {
  window.removeEventListener('resize', refreshFormFieldGridLabelWidths)
  for (const observer of detailTableResizeObservers.values()) observer.disconnect()
  for (const observer of formFieldGridResizeObservers.values()) observer.disconnect()
  detailTableResizeObservers.clear()
  detailTableScrollElements.clear()
  detailTableRefCallbacks.clear()
  formFieldGridResizeObservers.clear()
  formFieldGridElements.clear()
  formFieldGridRefCallbacks.clear()
})
watch(isDirty, dirty => workspace.setDirty(tabPath, dirty), { immediate: true })
// Given Link 候选项依赖当前单据字段，When 依赖值变化，Then 在下拉仍处于搜索状态时自动刷新候选项。
watch(() => JSON.stringify(document), () => {
  for (const [key, search] of activeLinkSearches) {
    const context = linkSearchContext(search.field, search.sourceField, search.source)
    const fingerprint = JSON.stringify(context?.sourceValues ?? {})
    if (fingerprint === search.contextFingerprint) continue
    search.contextFingerprint = fingerprint
    void searchLink(search.target, key, search.query, search.field, search.sourceField, search.source)
  }
})

function detailRows(field: RuntimeField): DocumentData[] {
  const value = document[field.name]
  return Array.isArray(value) ? value as DocumentData[] : []
}
function snapshot() {
  return JSON.stringify({ document, linkLabels, linkDescriptions })
}
function restoreSnapshot() {
  if (!savedSnapshot.value) return
  const saved = JSON.parse(savedSnapshot.value) as {
    document: DocumentData
    linkLabels: Record<string, string>
    linkDescriptions: Record<string, string>
  }
  Object.keys(document).forEach(key => { if (!(key in saved.document)) delete document[key] })
  Object.assign(document, saved.document)
  Object.keys(linkLabels).forEach(key => { if (!(key in saved.linkLabels)) delete linkLabels[key] })
  Object.assign(linkLabels, saved.linkLabels)
  Object.keys(linkDescriptions).forEach(key => { if (!(key in saved.linkDescriptions)) delete linkDescriptions[key] })
  Object.assign(linkDescriptions, saved.linkDescriptions)
}
async function protectFormNavigation(to: RouteLocationNormalized) {
  if (writePending.value) {
    notify({
      title: '单据操作正在提交',
      description: '请等待当前保存或提交操作完成后，再切换页面。',
      tone: 'warning',
      duration: 0,
    })
    return false
  }
  // 工作区内部切换只停用并缓存表单实例，不等同于放弃修改；真正离开工作区时仍保护未保存内容。
  if (!to.meta.public || !isDirty.value) return true
  const confirmed = await confirmAction({
    title: '放弃未保存的修改？',
    description: '当前单据有尚未保存的修改。离开页面后，这些修改将无法恢复。',
    confirmLabel: '放弃修改',
    cancelLabel: '继续编辑',
    tone: 'danger',
  })
  if (!confirmed) return false
  restoreSnapshot()
  workspace.setDirty(tabPath, false)
  return true
}
onBeforeRouteLeave(protectFormNavigation)
onBeforeRouteUpdate(protectFormNavigation)

function initializeDefaults() {
  Object.keys(document).forEach(key => delete document[key])
  Object.keys(linkLabels).forEach(key => delete linkLabels[key])
  Object.keys(linkDescriptions).forEach(key => delete linkDescriptions[key])
  Object.keys(linkOptions).forEach(key => delete linkOptions[key])
  Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
  Object.keys(invalidDateFields).forEach(key => delete invalidDateFields[key])
  Object.keys(linkLoading).forEach(key => { linkLoading[key] = false })
  for (const field of definition.value?.fields ?? []) {
    document[field.name] = field.defaultValue ?? (field.type === 'table' ? [] : '')
  }
}

function isCurrent(identity: { generation: number; path: string; doctype: string; id: string }) {
  return identity.generation === loadGeneration &&
    route.path === identity.path &&
    doctype.value === identity.doctype &&
    documentId.value === identity.id
}

async function hydrateLinkLabels(identity: { generation: number; path: string; doctype: string; id: string }) {
  const tasks: Promise<void>[] = []
  const add = (field: RuntimeField, value: unknown, key: string, display: unknown) => {
    if (field.type !== 'link' || typeof value !== 'string' || !value) return
    if (typeof display === 'string' && display) linkLabels[key] = display
    if (!field.target || (display && !field.showIdentifier)) return
    tasks.push(documentSource.value.getReference(field.target, value).then(option => {
      if (!isCurrent(identity)) return
      if (!linkLabels[key] && option?.label) linkLabels[key] = option.label
      if (field.showIdentifier && option?.description) linkDescriptions[key] = option.description
    }).catch(() => undefined))
  }
  for (const field of definition.value?.fields ?? []) {
    if (field.type === 'link') add(field, document[field.name], field.name, document[field.name + '_display'])
    if (field.type === 'table' && Array.isArray(document[field.name])) {
      const childRows = document[field.name] as DocumentData[]
      childRows.forEach((row, index) => {
        for (const child of field.childFields ?? []) {
          if (child.type === 'link') {
            add(child, row[child.name], childLinkKey(field.name, row, child.name), row[child.name + '_display'])
          }
        }
      })
    }
  }
  await Promise.all(tasks)
}

async function load() {
  linkRequests.beginDocument()
  const identity = {
    generation: ++loadGeneration,
    path: route.path,
    doctype: doctype.value,
    id: documentId.value,
  }
  if (!identity.doctype) return
  // 凭据由工作区内存状态交接；每次表单重新激活只消费一次，不从持久化存储恢复。
  oneTimeCredential.value = workspace.consumeOneTimeCredential(identity.path)
  busy.value = true
  error.value = ''
  conflict.value = false
  message.value = ''
  autoFetchedValues.clear()
  activeLinkSearches.clear()
  Object.keys(linkLoading).forEach(key => { linkLoading[key] = false })
  Object.keys(fetchRequestGeneration).forEach(key => { fetchRequestGeneration[key] += 1 })
  try {
    const meta = await documentSource.value.getMetadata(identity.doctype)
    if (!isCurrent(identity)) return
    definition.value = normalizeMetadata(meta.metadata)
    isEditing.value = !identity.id
    await loadFieldOptionDictionaries(definition.value.fields, dictionarySource.value)
    if (!isCurrent(identity)) return
    // 编号规则由当前数据源提供；平台控制面租户记录不属于普通业务单据编号体系。
    numberRule.value = null
    try {
      numberRule.value = await documentSource.value.getNumberRule(identity.doctype)
    } catch {
      numberRule.value = null
    }
    if (numberRule.value) {
      const numberMetadataField = definition.value.fields.find(field => field.name === numberRule.value?.numberField)
      if (numberMetadataField) {
        numberMetadataField.readOnly = !identity.id
          ? numberRule.value.mode === 'AUTO'
          : !numberRule.value.allowEditAfterCreate
      }
    }
    const documentLabel = definition.value.label || identity.doctype
    message.value = route.query.saved === '1' ? `${documentLabel}已保存` : ''
    workspace.updateTabTitle(identity.path, identity.id ? `${documentLabel} · ${identity.id.slice(0, 8)}` : `${documentLabel} · 新建`)
    initializeDefaults()
    if (identity.id) {
      const loaded = await documentSource.value.get(identity.doctype, identity.id)
      if (!isCurrent(identity)) return
      Object.assign(document, loaded)
      for (const field of definition.value.fields) {
        if (field.readOnlyAfterCreate) field.readOnly = true
      }
      workspace.updateTabTitle(identity.path, documentTabTitle(documentLabel, loaded as unknown as DocumentData, identity.id))
      await hydrateLinkLabels(identity)
      if (!isCurrent(identity)) return
    }
    savedSnapshot.value = snapshot()
  } catch (cause) {
    if (isCurrent(identity)) error.value = formatApiError(cause)
  } finally {
    if (isCurrent(identity)) busy.value = false
  }
}

function setDateValidation(path: string, invalid: boolean) {
  if (invalid) invalidDateFields[path] = true
  else {
    delete invalidDateFields[path]
    clearFieldError(path)
  }
}
function clearFieldError(path: string) {
  delete fieldErrors[path]
  error.value = ''
  conflict.value = false
}
function setFieldValue(name: string, value: string) {
  const field = definition.value?.fields.find(candidate => candidate.name === name)
  const previousValue = document[name]
  if (field?.type === 'link' && previousValue !== value) clearAutoFetchedValues(name, document)
  else markFetchValueManual(document, name)
  document[name] = value
  if (!value) {
    delete linkLabels[name]
    delete linkDescriptions[name]
    delete document[name + '_display']
  }
  clearFieldError(name)
}
function setChildValue(tableName: string, rowIndex: number, name: string, value: string) {
  const rows = document[tableName]
  if (!Array.isArray(rows)) return
  const row = rows[rowIndex] as DocumentData
  const childField = definition.value?.fields.find(candidate => candidate.name === tableName)
    ?.childFields?.find(candidate => candidate.name === name)
  const previousValue = row[name]
  const key = childLinkKey(tableName, row, name)
  if (childField?.type === 'link' && previousValue !== value) clearAutoFetchedValues(key, row)
  else markFetchValueManual(row, name)
  row[name] = value
  if (!value) {
    const key = childLinkKey(tableName, row, name)
    delete linkLabels[key]
    delete linkDescriptions[key]
    delete row[name + '_display']
  }
  clearFieldError(tableName + '[' + rowIndex + '].' + name)
}
function setLinkLabel(key: string, option: ZLinkOption) {
  linkLabels[key] = option.label
  if (option.description) linkDescriptions[key] = option.description
  else delete linkDescriptions[key]
}
function sameFetchedValue(current: unknown, fetched: unknown) {
  if (current == null || fetched == null) return current === fetched
  if (typeof current === 'number' || typeof fetched === 'number') {
    const currentNumber = Number(current)
    const fetchedNumber = Number(fetched)
    return Number.isFinite(currentNumber) && Number.isFinite(fetchedNumber) && currentNumber === fetchedNumber
  }
  return String(current) === String(fetched)
}
function isEmptyFetchTarget(value: unknown) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}
function invalidateFetchRequest(key: string) {
  fetchRequestGeneration[key] = (fetchRequestGeneration[key] ?? 0) + 1
}
function clearAutoFetchedValues(key: string, record: DocumentData) {
  invalidateFetchRequest(key)
  const state = autoFetchedValues.get(key)
  if (!state || state.record !== record) {
    autoFetchedValues.delete(key)
    return
  }
  for (const [fieldName, fetchedValue] of state.values) {
    if (sameFetchedValue(record[fieldName], fetchedValue)) record[fieldName] = ''
  }
  autoFetchedValues.delete(key)
}
function manualFetchFieldGeneration(record: DocumentData, fieldName: string) {
  return manualFetchFieldGenerations.get(record)?.get(fieldName) ?? 0
}
function markFetchValueManual(record: DocumentData, fieldName: string) {
  const generations = manualFetchFieldGenerations.get(record) ?? new Map<string, number>()
  generations.set(fieldName, manualFetchFieldGeneration(record, fieldName) + 1)
  manualFetchFieldGenerations.set(record, generations)
  for (const [key, state] of autoFetchedValues) {
    if (state.record !== record || !state.values.has(fieldName)) continue
    state.values.delete(fieldName)
    if (state.values.size === 0) autoFetchedValues.delete(key)
  }
}
async function fetchFromLink(
  field: RuntimeField,
  sourceFieldPath: string,
  trackingKey: string,
  record: DocumentData,
  scopeFields: RuntimeField[],
  option: ZLinkOption,
) {
  setLinkLabel(trackingKey, option)
  const mappings = scopeFields.filter(candidate => candidate.fetchFrom?.linkField === field.name)
  const currentDefinition = definition.value
  if (!field.target || mappings.length === 0 || !currentDefinition) return

  const generation = (fetchRequestGeneration[trackingKey] ?? 0) + 1
  fetchRequestGeneration[trackingKey] = generation
  const currentLoadGeneration = loadGeneration
  const filterContext = linkSearchContext(field, sourceFieldPath, record)
  const manualGenerations = new Map<string, number>(mappings.map(mapping => [
    mapping.name,
    manualFetchFieldGeneration(record, mapping.name),
  ] as const))
  try {
    const result = await documentSource.value.fetchReferenceValues(field.target, option.id, {
      sourceDoctype: currentDefinition.doctype,
      sourceField: sourceFieldPath,
      sourceValues: filterContext?.sourceValues ?? {},
    })
    if (fetchRequestGeneration[trackingKey] !== generation ||
        loadGeneration !== currentLoadGeneration ||
        String(record[field.name] ?? '') !== option.id) return

    const previous = autoFetchedValues.get(trackingKey)
    const nextValues = new Map(previous?.record === record ? previous.values : [])
    for (const targetField of mappings) {
      if (targetField.readOnly ||
          manualFetchFieldGeneration(record, targetField.name) !== manualGenerations.get(targetField.name)) continue
      const currentValue = record[targetField.name]
      const previousAutomaticValue = previous?.record === record &&
        previous.values.has(targetField.name) &&
        sameFetchedValue(currentValue, previous.values.get(targetField.name))
      if (!isEmptyFetchTarget(currentValue) && !previousAutomaticValue) {
        nextValues.delete(targetField.name)
        continue
      }
      const fetchedValue = result.values[targetField.name] ?? ''
      record[targetField.name] = fetchedValue
      nextValues.set(targetField.name, fetchedValue)
    }
    if (nextValues.size > 0) autoFetchedValues.set(trackingKey, { record, values: nextValues })
    else autoFetchedValues.delete(trackingKey)
  } catch (cause) {
    if (fetchRequestGeneration[trackingKey] === generation && loadGeneration === currentLoadGeneration) {
      error.value = formatApiError(cause)
    }
  }
}
function onTopLevelLinkSelected(field: RuntimeField, option: ZLinkOption) {
  void fetchFromLink(field, field.name, field.name, document, definition.value?.fields ?? [], option)
}
function onChildLinkSelected(tableName: string, rowIndex: number, field: RuntimeField, option: ZLinkOption) {
  const tableField = definition.value?.fields.find(candidate => candidate.name === tableName)
  const rows = document[tableName]
  const row = Array.isArray(rows) ? rows[rowIndex] as DocumentData : undefined
  const key = row ? childLinkKey(tableName, row, field.name) : tableName + '.' + rowIndex + '.' + field.name
  if (!tableField || !row) {
    setLinkLabel(key, option)
    return
  }
  row[field.name + '_display'] = option.label
  void fetchFromLink(field, tableName + '.' + field.name, key, row, tableField.childFields ?? [], option)
}
function linkedDocumentHref(target: string, id: string) {
  if (!target || !id) return undefined
  return '/developer/documents/' + encodeURIComponent(target) + '/' + encodeURIComponent(id)
}
function openLinkedDocument(target: string, id: string) {
  if (!target || !id) return
  void router.push(linkedDocumentHref(target, id)!)
}
function navigateLinkedDocument(event: Event, target: string, id: string) {
  if (event instanceof MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (window.getSelection()?.isCollapsed === false) return
  }
  openLinkedDocument(target, id)
}
function linkFilterDependencies(field: RuntimeField) {
  return [...new Set(Object.values(field.filters ?? {})
    .flatMap(filter => typeof filter === 'object' && filter !== null && 'field' in filter ? [filter.field] : []))]
}
function linkSearchContext(field: RuntimeField, sourceField: string, source: DocumentData) {
  if (!Object.keys(field.filters ?? {}).length) return undefined
  const dependencies = linkFilterDependencies(field)
  return {
    sourceDoctype: definition.value?.doctype ?? '',
    sourceField,
    sourceValues: Object.fromEntries(dependencies.map(name => [name, source[name] ?? null])),
  }
}
async function searchLink(
  target: string,
  key: string,
  query: string,
  field: RuntimeField,
  sourceField: string,
  source: DocumentData,
) {
  if (!target) return
  const context = linkSearchContext(field, sourceField, source)
  const dependencies = linkFilterDependencies(field)
  if (context && dependencies.length) {
    activeLinkSearches.set(key, {
      target, field, sourceField, source, query,
      contextFingerprint: JSON.stringify(context.sourceValues),
    })
  } else {
    activeLinkSearches.delete(key)
  }
  const request = linkRequests.begin(key)
  linkLoading[key] = true
  try {
    const result = await documentSource.value.searchReferences(target, query, 20, context)
    if (linkRequests.isCurrent(request)) linkOptions[key] = result.items
  } catch (cause) {
    if (linkRequests.isCurrent(request)) error.value = formatApiError(cause)
  } finally {
    if (linkRequests.isCurrent(request)) linkLoading[key] = false
  }
}
function detailRowKey(row: DocumentData) {
  let key = detailRowKeys.get(row)
  if (!key) {
    key = 'row-' + (++nextDetailRowKey)
    detailRowKeys.set(row, key)
  }
  return key
}
function addDetailRow(field: RuntimeField) {
  const row: DocumentData = {}
  detailRowKey(row)
  for (const child of field.childFields ?? []) row[child.name] = child.defaultValue ?? ''
  if (!Array.isArray(document[field.name])) document[field.name] = []
  ;(document[field.name] as DocumentData[]).push(row)
}
function removeDetailRow(field: RuntimeField, rowIndex: number) {
  const rows = document[field.name]
  if (!Array.isArray(rows)) return
  const removed = rows[rowIndex] as DocumentData | undefined
  if (!removed) return
  const rowPrefix = field.name + '.' + detailRowKey(removed) + '.'
  rows.splice(rowIndex, 1)
  for (const key of autoFetchedValues.keys()) {
    if (key.startsWith(rowPrefix)) {
      autoFetchedValues.delete(key)
      invalidateFetchRequest(key)
    }
  }
  linkRequests.invalidatePrefix(rowPrefix)
  for (const key of activeLinkSearches.keys()) {
    if (key.startsWith(rowPrefix)) activeLinkSearches.delete(key)
  }
  for (const key of Object.keys(linkOptions)) if (key.startsWith(rowPrefix)) delete linkOptions[key]
  for (const key of Object.keys(linkLoading)) if (key.startsWith(rowPrefix)) delete linkLoading[key]
  for (const key of Object.keys(linkLabels)) if (key.startsWith(rowPrefix)) delete linkLabels[key]
  for (const key of Object.keys(linkDescriptions)) if (key.startsWith(rowPrefix)) delete linkDescriptions[key]
  Object.keys(fieldErrors).filter(key => key.startsWith(field.name + '[')).forEach(key => delete fieldErrors[key])
}
function detailCellId(tableName: string, rowIndex: number, columnIndex: number) {
  return tableName + '-' + rowIndex + '-' + columnIndex
}
async function onDetailKeydown(event: KeyboardEvent, tableName: string, rowIndex: number, columnIndex: number) {
  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
  const source = event.target as HTMLElement
  if (source.getAttribute('aria-expanded') === 'true') return
  const tableField = definition.value?.fields.find(field => field.name === tableName)
  const children = tableField?.childFields ?? []
  if (!children.length) return
  let nextRow = rowIndex
  let nextColumn = columnIndex
  if (event.key === 'ArrowDown') nextRow++
  else if (event.key === 'ArrowUp') nextRow--
  else {
    nextColumn++
    while (nextRow < detailRows(tableField!).length && nextColumn < children.length && children[nextColumn]?.readOnly) nextColumn++
    while (nextColumn >= children.length) {
      nextRow++
      nextColumn = 0
      while (nextColumn < children.length && children[nextColumn]?.readOnly) nextColumn++
    }
  }
  if (nextRow < 0 || nextRow >= detailRows(tableField!).length || nextColumn >= children.length) return
  event.preventDefault()
  await nextTick()
  const target = window.document.querySelector<HTMLElement>('[data-grid-cell="' + detailCellId(tableName, nextRow, nextColumn) + '"]')
  target?.focus()
}
function fieldError(path: string) {
  return fieldErrors[path] ?? ''
}
function cleanRows(field: RuntimeField, value: unknown) {
  if (!Array.isArray(value)) return []
  const childFields = (field.childFields ?? []).filter(child => !child.readOnly)
  const allowed = new Set(['id', 'line_no', ...childFields.map(child => child.name)])
  return value.map(rowValue => {
    const row = rowValue as DocumentData
    const payload = Object.fromEntries(Object.entries(row).filter(([key]) => allowed.has(key)))
    for (const child of childFields) {
      if (payload[child.name] === '' && !child.required) payload[child.name] = null
    }
    return payload
  })
}
function preparePayload() {
  const payload: DocumentData = {}
  for (const field of definition.value?.fields ?? []) {
    if (field.readOnly) continue
    if (field.type === 'table') payload[field.name] = cleanRows(field, document[field.name])
    else {
      const value = document[field.name]
      payload[field.name] = value === '' && !field.required ? null : value
    }
  }
  if (documentId.value && Number.isInteger(document.version)) payload.version = document.version
  return payload
}
function focusFirstInvalidField() {
  const invalidPaths = [...Object.keys(fieldErrors), ...Object.keys(invalidDateFields)]
  for (const section of formSections.value) {
    const hasInvalidMoreField = section.moreFields.some(field =>
      invalidPaths.some(path => path === field.name || path.startsWith(field.name + '[')),
    )
    if (hasInvalidMoreField) expandedMoreSections[section.key] = true
  }
  // Given 更多信息中的字段出现校验错误，When 等待展开区域完成渲染，Then 焦点移动到第一个无效控件。
  void nextTick(() => {
    const target = window.document.querySelector<HTMLElement>('[data-testid="document-form"] [aria-invalid="true"]')
    target?.focus()
  })
}
function handleSaveError(cause: unknown) {
  if (cause instanceof ApiRequestError) {
    const errors = cause.detail.fieldErrors ?? []
    for (const item of errors) fieldErrors[item.field] = item.message
    if (errors.length) focusFirstInvalidField()
    conflict.value = cause.detail.code === 'VERSION_CONFLICT'
    error.value = conflict.value
      ? `这张${definition.value?.label || doctype.value}已被其他用户修改。请重新加载最新版本后再继续。`
      : formatApiError(cause)
    return
  }
  error.value = formatApiError(cause)
}
async function copyOneTimeCredential() {
  if (!oneTimeCredential.value) return
  try {
    await navigator.clipboard.writeText(oneTimeCredential.value.value)
    notify({ title: '凭据已复制', tone: 'success' })
  } catch {
    error.value = '无法访问剪贴板，请手动复制凭据。'
  }
}

async function save() {
  if (busy.value || !definition.value) return
  const identity = { generation: loadGeneration, path: route.path, doctype: doctype.value, id: documentId.value }
  error.value = ''
  message.value = ''
  conflict.value = false
  Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
  const invalidDatePaths = Object.keys(invalidDateFields)
  if (invalidDatePaths.length) {
    for (const path of invalidDatePaths) fieldErrors[path] = '请输入有效日期（YYYY-MM-DD）'
    error.value = '请先修正日期字段后再保存。'
    focusFirstInvalidField()
    return
  }
  busy.value = true
  writePending.value = true
  try {
    const payload = preparePayload()
    let saved: DocumentRecord
    if (identity.id) {
      saved = await documentSource.value.update(identity.doctype, identity.id, payload)
    } else {
      const created = await documentSource.value.create(identity.doctype, payload)
      if ((created as DocumentCreateResult).kind === 'created') {
        const result = created as DocumentCreateResult
        saved = result.record
        oneTimeCredential.value = result.oneTimeCredential ?? null
      } else {
        saved = created as DocumentRecord
      }
    }
    if (!isCurrent(identity)) return
    Object.assign(document, saved)
    if (saved.id) {
      for (const field of definition.value.fields) {
        if (field.readOnlyAfterCreate) field.readOnly = true
      }
    }
    if (definition.value.doctype === 'Option Dictionary') invalidateOptionDictionaries(undefined, dictionaryScopeKey.value)
    await hydrateLinkLabels(identity)
    if (!isCurrent(identity)) return
    savedSnapshot.value = snapshot()
    message.value = `${definition.value.label || identity.doctype}已保存`
    isEditing.value = false
    writePending.value = false
    if (!identity.id && saved.id) {
      const targetPath = (documentRouteBase.value || '/developer/documents/' + encodeURIComponent(identity.doctype)) + '/' + encodeURIComponent(saved.id)
      if (oneTimeCredential.value) workspace.handoffOneTimeCredential(targetPath, oneTimeCredential.value)
      const failure = await router.replace({ path: targetPath, query: { saved: '1' } })
      if (!failure && route.path === targetPath) {
        tabPath = targetPath
        workspace.replaceTabPath(identity.path, targetPath)
        workspace.updateTabTitle(targetPath, documentTabTitle(
          definition.value.label || identity.doctype,
          saved as unknown as DocumentData,
          saved.id,
        ))
      }
    } else {
      workspace.updateTabTitle(identity.path, documentTabTitle(
        definition.value.label || identity.doctype,
        saved as unknown as DocumentData,
        identity.id,
      ))
    }
  } catch (cause) {
    if (isCurrent(identity)) handleSaveError(cause)
  } finally {
    writePending.value = false
    if (identity.generation === loadGeneration) busy.value = false
  }
}
async function deleteDocument() {
  if (!documentId.value || !Number.isInteger(document.version) || busy.value || writePending.value || isDirty.value) return
  const label = definition.value?.label || doctype.value
  const confirmed = await confirmAction({
    title: '删除' + label,
    description: '删除后不能恢复。该记录的明细也会一并删除，是否继续？',
    confirmLabel: '删除',
    tone: 'danger',
  })
  if (!confirmed) return
  busy.value = true
  writePending.value = true
  error.value = ''
  try {
    await documentSource.value.delete(doctype.value, documentId.value, Number(document.version))
    if (definition.value?.doctype === 'Option Dictionary') invalidateOptionDictionaries(undefined, dictionaryScopeKey.value)
    notify({ title: label + '已删除', tone: 'success' })
    workspace.closeTab(tabPath)
    await router.replace(documentRouteBase.value || '/developer/lists/' + encodeURIComponent(doctype.value))
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    writePending.value = false
    busy.value = false
  }
}
function beginEditing() {
  if (!statusAllowsEditing.value || !documentId.value) return
  isEditing.value = true
  error.value = ''
  message.value = ''
}


async function reloadLatest() {
  message.value = ''
  await load()
  message.value = '已重新加载服务端最新版本，未保存的修改已放弃。'
}
function linkDisplay(field: RuntimeField) {
  return linkLabels[field.name] || String(document[field.name + '_display'] ?? '')
}
function linkIdentifierDisplay(field: RuntimeField) {
  return field.showIdentifier ? linkDescriptions[field.name] || '' : undefined
}
function childLinkKey(tableName: string, row: DocumentData, childName: string) {
  return tableName + '.' + detailRowKey(row) + '.' + childName
}
function childLinkDisplay(tableName: string, row: DocumentData, child: RuntimeField) {
  return linkLabels[childLinkKey(tableName, row, child.name)] || String(row[child.name + '_display'] ?? '')
}
function detailFieldValue(row: DocumentData, field: RuntimeField) {
  return calculatedFieldValue(field, document, row, definition.value?.fields ?? [])
}
function fieldValue(field: RuntimeField) {
  return calculatedFieldValue(field, document, undefined, definition.value?.fields ?? [])
}
function readOnlyFieldDisplay(field: RuntimeField, value: unknown) {
  const text = String(value ?? '')
  if (!text || !['money', 'quantity', 'decimal'].includes(field.type)) return text
  const [integer, fraction] = text.split('.')
  return integer!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction === undefined ? '' : '.' + fraction)
}
function summaryField(table: RuntimeField) {
  return calculatedDocumentFields.value.find(field => field.calculation?.table === table.name)
}
function summaryColumnIndex(table: RuntimeField) {
  const target = summaryField(table)?.calculation?.field
  const index = (table.childFields ?? []).findIndex(child => child.name === target)
  return index >= 0 ? index : Math.max((table.childFields?.length ?? 1) - 1, 0)
}
onActivated(() => {
  // 用户明确关闭并放弃标签后，重新打开才从服务端重载；普通切换仅保留当前表单实例。
  const wasDiscarded = workspace.consumeTabDiscarded(tabPath)
  if (wasDiscarded || (!isDirty.value && !writePending.value)) void load()
})
</script>

<template>
  <section data-testid="document-form" class="flex h-full min-h-0 w-full min-w-0 flex-col gap-3 overflow-y-auto text-ztx-text">
    <ZAlert v-if="error" :tone="conflict ? 'warning' : 'error'" role="alert">{{ error }}</ZAlert>
    <div v-if="conflict" class="flex justify-end">
      <ZButton variant="secondary" size="sm" :disabled="busy" @click="reloadLatest">重新加载最新版本</ZButton>
    </div>
    <ZAlert v-if="message" tone="success">{{ message }}</ZAlert>
    <div v-if="oneTimeCredential" class="flex min-w-0 flex-wrap items-center gap-3 rounded-ztx-md border border-ztx-border bg-ztx-surface-warm p-3" data-testid="one-time-credential" role="status">
      <div class="min-w-0 flex-1">
        <strong class="block text-ztx-body">{{ oneTimeCredential.label }}</strong>
        <code class="mt-1 block break-all font-mono text-ztx-caption">{{ oneTimeCredential.value }}</code>
        <p class="mt-1 text-ztx-caption text-ztx-muted">此凭据仅显示本次结果，请立即复制并安全交付；离开页面后无法再次查看。</p>
      </div>
      <ZButton variant="secondary" size="sm" @click="copyOneTimeCredential">复制凭据</ZButton>
    </div>

    <div v-for="(section, sectionIndex) in formSections" :key="section.label" class="form-field-section rounded-ztx-md border border-ztx-border bg-ztx-surface py-4 px-2">
      <div data-testid="form-section-header" class="mb-3 flex items-center justify-between gap-3 border-b border-ztx-border pb-2">
        <div class="flex min-w-0 items-center gap-2">
          <h2 class="m-0 text-ztx-section-title font-semibold">{{ section.label }}</h2>
          <button
            v-if="section.moreFields.length"
            type="button"
            data-testid="form-more-toggle"
            :aria-label="moreFieldsExpanded(section) ? '收起更多信息' : '展开更多信息'"
            :title="moreFieldsExpanded(section) ? '收起更多信息' : '展开更多信息'"
            class="form-more-toggle inline-flex size-7 shrink-0 items-center justify-center rounded-ztx-sm text-ztx-muted hover:bg-ztx-surface-hover-warm hover:text-ztx-text"
            :aria-expanded="moreFieldsExpanded(section)"
            @click="toggleMoreFields(section)"
          >
            <span aria-hidden="true" class="form-more-chevron" :class="{ 'is-expanded': moreFieldsExpanded(section) }" />
          </button>
        </div>
        <ZButton
          v-if="sectionIndex === 0 && (isEditing || documentId)"
          :data-testid="isEditing ? 'document-save' : 'document-edit'"
          size="sm"
          :disabled="busy || writePending || !statusAllowsEditing || (isEditing && !isDirty)"
          :title="!statusAllowsEditing ? '当前状态不允许编辑' : undefined"
          @click="isEditing ? save() : beginEditing()"
        >{{ isEditing ? (busy ? '保存中…' : '保存') : '编辑' }}</ZButton>
      </div>
      <div :ref="formFieldGridRef(section.key)" data-testid="form-field-grid" data-max-columns="4" class="form-field-grid">
        <template v-for="item in section.layoutItems" :key="item.field.name">
          <div class="contents" :data-field-name="item.field.name" v-show="!item.isMore || moreFieldsExpanded(section)">
          <ZFormField v-if="item.field.type !== 'table'" :label="item.field.label || item.field.name" :field-id="'doc-' + item.field.name"
            :required="item.field.required" :error="fieldError(item.field.name)" data-form-field-item>
            <ZLinkSelect
              v-if="item.field.type === 'link' && item.field.target"
              :id="'doc-' + item.field.name"
              :required="item.field.required"
              :model-value="String(document[item.field.name] ?? '')"
              :display-value="linkDisplay(item.field)"
              :identifier-value="linkIdentifierDisplay(item.field)"
              :show-option-description="item.field.showOptionDescription"
              :href="linkedDocumentHref(item.field.target, String(document[item.field.name] ?? ''))"
              :options="linkOptions[item.field.name] ?? []"
              :loading="linkLoading[item.field.name]"
              :readonly="!editable || item.field.readOnly"
              :disabled="busy"
              :invalid="!!fieldError(item.field.name)"
              :aria-label="item.field.label || item.field.name"
              :data-testid="'link-field-' + item.field.name"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              @update:model-value="setFieldValue(item.field.name, $event)"
              @search="searchLink(item.field.target, item.field.name, $event, item.field, item.field.name, document)"
              @select="onTopLevelLinkSelected(item.field, $event)"
              @activate="navigateLinkedDocument($event, item.field.target ?? '', String(document[item.field.name] ?? ''))"
            />
            <ZSelect
              v-else-if="item.field.type === 'select'"
              :id="'doc-' + item.field.name"
              :name="item.field.name"
              :required="item.field.required"
              :model-value="String(document[item.field.name] ?? '')"
              :options="[{ value: '', label: '请选择' }, ...getFieldOptionOptions(item.field.dictionary, item.field.options ?? [], {}, dictionaryScopeKey)]"
              :disabled="busy"
              :readonly="!editable || item.field.readOnly"
              :data-testid="'readonly-select-' + item.field.name"
              :invalid="!!fieldError(item.field.name)"
              :aria-label="item.field.label || item.field.name"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              @update:model-value="setFieldValue(item.field.name, $event)"
            />
            <ZDatePicker
              v-else-if="item.field.type === 'date'"
              :id="'doc-' + item.field.name"
              :name="item.field.name"
              :required="item.field.required"
              :model-value="String(fieldValue(item.field) ?? '')"
              :disabled="busy || item.field.readOnly || !editable"
              :invalid="!!fieldError(item.field.name)"
              :aria-label="item.field.label || item.field.name"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              @update:model-value="setFieldValue(item.field.name, $event)"
              @validation-change="setDateValidation(item.field.name, $event)"
            />
            <div
              v-else-if="!editable || item.field.readOnly"
              :id="'doc-' + item.field.name"
              role="textbox"
              aria-readonly="true"
              :aria-label="item.field.label || item.field.name"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              :title="readOnlyFieldDisplay(item.field, fieldValue(item.field))"
              :data-testid="'readonly-field-' + item.field.name"
              class="ztx-form-readonly-value flex h-ztx-control w-full min-w-0 items-center overflow-hidden rounded-ztx-sm border border-ztx-disabled-border bg-ztx-disabled-bg px-2.5 text-ztx-body text-ztx-disabled-text select-text cursor-default"
              :class="{ 'justify-end text-right tabular-nums': ['money', 'quantity', 'decimal'].includes(item.field.type) }"
            >{{ readOnlyFieldDisplay(item.field, fieldValue(item.field)) }}</div>
            <ZInputNumber
              v-else-if="['money', 'quantity', 'decimal'].includes(item.field.type)"
              :id="'doc-' + item.field.name"
              :required="item.field.required"
              :model-value="String(fieldValue(item.field) ?? '')"
              :precision="item.field.precision ?? (item.field.type === 'money' ? 2 : undefined)"
              :min="item.field.min"
              :max="item.field.max"
              :step="numberInputStep(item.field)"
              :show-stepper="item.field.showStepper"
              :disabled="busy"
              :readonly="!editable || item.field.readOnly"
              :invalid="!!fieldError(item.field.name)"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              @update:model-value="setFieldValue(item.field.name, $event)"
            />
            <ZInput
              v-else
              :id="'doc-' + item.field.name"
              :required="item.field.required"
              :model-value="String(fieldValue(item.field) ?? '')"
              type="text"
              :disabled="busy"
              :readonly="!editable || item.field.readOnly"
              :invalid="!!fieldError(item.field.name)"
              :aria-describedby="fieldError(item.field.name) ? 'doc-' + item.field.name + '-error' : undefined"
              @update:model-value="setFieldValue(item.field.name, $event)"
            />
          </ZFormField>

          <div v-else data-form-field-item class="col-span-full min-w-0">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <h3 class="m-0 text-ztx-body font-semibold">{{ item.field.label || item.field.name }}</h3>
                <small v-if="fieldError(item.field.name)" class="text-ztx-caption text-ztx-danger" role="alert">{{ fieldError(item.field.name) }}</small>
                <span v-if="detailTableScrollStates[item.field.name]?.hasOverflow" data-testid="detail-table-overflow-hint" class="mt-1 block text-ztx-caption text-ztx-muted">
                  {{ detailTableScrollStates[item.field.name]?.canScrollRight ? '可横向滚动查看全部字段' : '可向左滚动查看其他字段' }}
                </span>
              </div>
              <ZButton variant="secondary" size="sm" :disabled="busy || item.field.readOnly || !editable" @click="addDetailRow(item.field)">添加明细</ZButton>
            </div>
            <div class="relative min-w-0">
              <div
                data-testid="detail-table-scroll"
                role="region"
                :aria-label="detailTableRegionLabel(item.field)"
                :ref="detailTableScrollRef(item.field.name)"
                @scroll="updateDetailTableScrollState(item.field.name)"
                tabindex="0"
                class="overflow-x-auto rounded-ztx-sm border border-ztx-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30"
              >
              <table class="w-full min-w-[850px] border-collapse text-left text-ztx-body">
                <thead class="bg-ztx-surface-soft text-ztx-caption text-ztx-muted">
                  <tr class="border-b border-ztx-border">
                    <th class="sticky left-0 z-20 w-10 bg-ztx-surface-soft px-2 py-2">#</th>
                    <th v-for="child in item.field.childFields ?? []" :key="child.name" :class="[child.type === 'date' ? 'min-w-52' : 'min-w-32', 'px-2 py-2']">{{ child.label || child.name }}</th>
                    <th class="sticky right-0 z-20 w-16 min-w-16 bg-ztx-surface-soft px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rowIndex) in detailRows(item.field)" :key="detailRowKey(row)" class="border-b border-ztx-border last:border-0">
                    <td class="sticky left-0 z-10 bg-ztx-surface px-2 py-2 text-ztx-caption text-ztx-muted">{{ Number(rowIndex) + 1 }}</td>
                    <td v-for="(child, childIndex) in item.field.childFields ?? []" :key="child.name" :class="[child.type === 'date' ? 'min-w-52' : 'min-w-32', 'px-2 py-1.5 align-top']">
                      <ZLinkSelect v-if="child.type === 'link' && child.target" :required="child.required"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :model-value="String(detailFieldValue(row, child))"
                        :display-value="childLinkDisplay(item.field.name, row, child)"
                        :options="linkOptions[childLinkKey(item.field.name, row, child.name)] ?? []"
                        :loading="linkLoading[childLinkKey(item.field.name, row, child.name)]"
                        :disabled="busy"
                        :readonly="!editable || child.readOnly || item.field.readOnly"
                        :invalid="!!fieldError(item.field.name + '[' + rowIndex + '].' + child.name)"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        @update:model-value="setChildValue(item.field.name, Number(rowIndex), child.name, $event)"
                        @search="searchLink(child.target, childLinkKey(item.field.name, row, child.name), $event, child, item.field.name + '.' + child.name, row)"
                        @select="onChildLinkSelected(item.field.name, Number(rowIndex), child, $event)"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)" />
                      <ZSelect
                        v-else-if="child.type === 'select'"
                        :name="child.name"
                        :required="child.required"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :model-value="String(row[child.name] ?? '')"
                        :options="[{ value: '', label: '请选择' }, ...getFieldOptionOptions(child.dictionary, child.options ?? [], {}, dictionaryScopeKey)]"
                        :disabled="busy"
                        :readonly="!editable || child.readOnly || item.field.readOnly"
                        :data-testid="'readonly-select-' + item.field.name + '-' + rowIndex + '-' + child.name"
                        :invalid="!!fieldError(item.field.name + '[' + rowIndex + '].' + child.name)"
                        :aria-label="child.label || child.name"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        @update:model-value="setChildValue(item.field.name, Number(rowIndex), child.name, $event)"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)"
                      />
                      <ZDatePicker
                        v-else-if="child.type === 'date'"
                        :name="child.name"
                        :required="child.required"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :model-value="String(detailFieldValue(row, child) ?? '')"
                        :disabled="busy || child.readOnly || item.field.readOnly || !editable"
                        :invalid="!!fieldError(item.field.name + '[' + rowIndex + '].' + child.name)"
                        :aria-label="child.label || child.name"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        @update:model-value="setChildValue(item.field.name, Number(rowIndex), child.name, $event)"
                        @validation-change="setDateValidation(item.field.name + '[' + rowIndex + '].' + child.name, $event)"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)"
                      />
                      <div
                        v-else-if="!editable || child.readOnly || item.field.readOnly"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :data-testid="'readonly-cell-' + item.field.name + '-' + rowIndex + '-' + child.name"
                        role="textbox"
                        aria-readonly="true"
                        :aria-label="child.label || child.name"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        :title="readOnlyFieldDisplay(child, detailFieldValue(row, child))"
                        tabindex="0"
                        class="ztx-form-readonly-value flex h-ztx-control min-w-0 items-center overflow-hidden rounded-ztx-sm border border-ztx-disabled-border bg-ztx-disabled-bg px-2.5 text-ztx-body text-ztx-disabled-text select-text cursor-default"
                        :class="{ 'justify-end text-right tabular-nums': ['money', 'quantity', 'decimal'].includes(child.type) }"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)"
                      >{{ readOnlyFieldDisplay(child, detailFieldValue(row, child)) }}</div>
                      <ZInputNumber
                        v-else-if="['money', 'quantity', 'decimal'].includes(child.type)"
                        :required="child.required"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :model-value="String(detailFieldValue(row, child) ?? '')"
                        :precision="child.precision ?? (child.type === 'money' ? 2 : undefined)"
                        :min="child.min"
                        :max="child.max"
                        :step="numberInputStep(child)"
                        :show-stepper="child.showStepper"
                        :disabled="busy"
                        :readonly="!editable || child.readOnly || item.field.readOnly"
                        :invalid="!!fieldError(item.field.name + '[' + rowIndex + '].' + child.name)"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        @update:model-value="setChildValue(item.field.name, Number(rowIndex), child.name, $event)"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)"
                      />
                      <ZInput
                        v-else
                        :required="child.required"
                        :data-grid-cell="detailCellId(item.field.name, Number(rowIndex), childIndex)"
                        :model-value="String(detailFieldValue(row, child) ?? '')"
                        type="text"
                        :disabled="busy"
                        :readonly="!editable || child.readOnly || item.field.readOnly"
                        :invalid="!!fieldError(item.field.name + '[' + rowIndex + '].' + child.name)"
                        :aria-describedby="fieldError(item.field.name + '[' + rowIndex + '].' + child.name) ? detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error' : undefined"
                        @update:model-value="setChildValue(item.field.name, Number(rowIndex), child.name, $event)"
                        @keydown="onDetailKeydown($event, item.field.name, Number(rowIndex), childIndex)"
                      />
                      <small v-if="fieldError(item.field.name + '[' + rowIndex + '].' + child.name)" :id="detailCellId(item.field.name, Number(rowIndex), childIndex) + '-error'" class="mt-1 block text-ztx-caption text-ztx-danger" role="alert">
                        {{ fieldError(item.field.name + '[' + rowIndex + '].' + child.name) }}
                      </small>
                    </td>
                    <td class="sticky right-0 z-10 w-16 min-w-16 bg-ztx-surface px-2 py-2 text-right">
                      <button type="button" :aria-label="'删除第 ' + (Number(rowIndex) + 1) + ' 行'" class="inline-flex min-h-10 min-w-12 whitespace-nowrap items-center justify-center rounded-ztx-sm px-2 text-ztx-muted hover:bg-ztx-surface-hover-warm hover:text-ztx-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ztx-primary/30 disabled:opacity-40" :disabled="busy || item.field.readOnly || !editable"
                        @click="removeDetailRow(item.field, Number(rowIndex))">删除</button>
                    </td>
                  </tr>
                  <tr v-if="detailRows(item.field).length === 0">
                    <td :colspan="(item.field.childFields?.length ?? 0) + 2" class="px-3 py-7 text-center text-ztx-caption text-ztx-muted">暂无明细，请添加数据</td>
                  </tr>
                </tbody>
                <tfoot v-if="summaryField(item.field)">
                  <tr class="bg-ztx-surface-soft font-semibold">
                    <td :colspan="summaryColumnIndex(item.field) + 1" class="px-3 py-2 text-right">{{ summaryField(item.field)?.label || '合计' }}</td>
                    <td data-testid="detail-summary-value" class="px-2 py-2 text-right tabular-nums">{{ fieldValue(summaryField(item.field)!) }}</td>
                    <td v-if="(item.field.childFields?.length ?? 0) > summaryColumnIndex(item.field) + 1" :colspan="(item.field.childFields?.length ?? 0) - summaryColumnIndex(item.field) - 1" />
                    <td />
                  </tr>
                </tfoot>
              </table>
              </div>
              <div
                v-if="detailTableScrollStates[item.field.name]?.canScrollLeft"
                data-testid="detail-table-left-overflow-cue"
                aria-hidden="true"
                class="pointer-events-none absolute inset-y-0 left-10 z-10 w-5 bg-gradient-to-r from-ztx-surface to-transparent"
              />
              <div
                v-if="detailTableScrollStates[item.field.name]?.canScrollRight"
                data-testid="detail-table-right-overflow-cue"
                aria-hidden="true"
                class="pointer-events-none absolute inset-y-0 right-16 z-10 w-4 bg-gradient-to-l from-ztx-surface to-transparent"
              />
            </div>
            <p class="mt-2 text-ztx-caption text-ztx-muted">可使用 Tab 在单元格间移动，Enter / ↑ / ↓ 在明细行间导航；计算字段由服务端重新计算并校验。</p>
          </div>
          </div>
        </template>

      </div>
    </div>

    <footer data-testid="form-footer" class="sticky bottom-0 z-20 mt-auto flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-t border-ztx-border bg-ztx-surface/95 px-3 py-3 backdrop-blur">
      <div class="flex min-w-0 items-center gap-3">
        <span class="text-ztx-caption text-ztx-muted">
          {{ documentId ? '单据 ' + (displayNumber || documentId) : '新建' + (definition?.label || doctype) }}
          <span v-if="isDirty" class="ml-2 text-ztx-warning">有未保存修改</span>
        </span>
        <ZButton v-if="documentId && props.allowDelete" variant="ghost" class="!text-ztx-danger" :disabled="busy || writePending || isDirty" @click="deleteDocument">删除</ZButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.form-field-section {
  container-type: inline-size;
}

.form-field-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(17.5rem, 1fr));
  align-items: start;
  column-gap: 12px;
  row-gap: 0.75rem;
}

/* 同一列共用最宽标签的实际宽度，输入控件在列内保持上下对齐。 */
@media (min-width: 761px) {
  .form-field-grid :deep(.ztx-form-field__label) {
    width: var(--form-field-label-width, max-content);
    justify-content: flex-end;
    text-align: right;
  }

  .form-field-grid :deep(.ztx-form-field) {
    column-gap: 0.5rem;
  }
}

/* 每列至少 280px；四列等宽，宽度不足时依次切换为三列、两列和单列。 */
@container (width < 72.25rem) {
  .form-field-grid {
    grid-template-columns: repeat(3, minmax(17.5rem, 1fr));
  }
}

@container (width < 54rem) {
  .form-field-grid {
    grid-template-columns: repeat(2, minmax(17.5rem, 1fr));
  }
}

@container (width < 35.75rem) {
  .form-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 窄视口下应用壳层可能保留最小宽度；仍按视口切换为单列，避免窄屏挤成双列。 */
@media (max-width: 760px) {
  .form-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.form-more-chevron {
  width: 0.4rem;
  height: 0.4rem;
  border-right: 1px solid currentColor;
  border-bottom: 1px solid currentColor;
  transform: translateY(-0.1rem) rotate(45deg);
  transition: transform 150ms ease;
}

.form-more-chevron.is-expanded {
  transform: translateY(0.1rem) rotate(225deg);
}

</style>
