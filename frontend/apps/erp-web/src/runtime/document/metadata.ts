export interface RuntimeCalculation {
  operation: 'multiply' | 'sum'
  fields?: string[]
  table?: string
  field?: string
  precision?: number
  roundingMode?: 'HALF_UP' | 'HALF_EVEN' | 'DOWN' | 'UP' | 'CEILING' | 'FLOOR'
}

export interface RuntimeFetchFrom {
  linkField: string
  sourceField: string
}

export interface RuntimeField {
  name: string
  label?: string
  type: string
  required?: boolean
  minLength?: number
  maxLength?: number
  placeholder?: string
  pattern?: string
  readOnly?: boolean
  readOnlyAfterCreate?: boolean
  createReadOnly?: boolean
  unique?: boolean
  target?: string
  showIdentifier?: boolean
  showOptionDescription?: boolean
  filters?: Record<string, string | { field: string }>
  fetchFrom?: RuntimeFetchFrom
  dictionary?: string
  defaultValue?: unknown
  options?: string[]
  childFields?: RuntimeField[]
  calculation?: RuntimeCalculation
  precision?: number
  min?: string
  max?: string
  showStepper?: boolean
}

export interface RuntimeListAction {
  name: string
  label: string
  visibleWhen?: { field: string; equals?: string; values?: string[] }
  confirmation?: {
    title: string
    description: string
    confirmLabel?: string
    tone?: 'primary' | 'danger'
  }
}

export interface RuntimeSection {
  label: string
  fields: string[]
  moreFields: string[]
}

/**
 * Route parameters are normally snake_case while Metadata carries display DocType
 * names (for example, "Purchase Order"). Normalize both forms before comparing.
 */
export function normalizeDoctypeKey(value: string): string {
  return value.trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
}
export interface RuntimeDefinition {
  doctype: string
  label?: string
  displayField?: string
  canCreate: boolean
  quickEntryFields: string[]
  identifierField?: string
  fields: RuntimeField[]
  list: {
    columns: string[]
    pinnedColumns: string[]
    filters: string[]
    sort: string[]
    search: string[]
    defaultSearchField?: string
    quickFilters: string[]
    actions?: RuntimeListAction[]
  }
  form: { fields: string[]; sections: RuntimeSection[]; statusField?: string; editableValues: string[] }
}

function runtimeFieldType(value: unknown): string {
  switch (String(value ?? 'Text')) {
    case 'Text': return 'input'
    case 'Link': return 'link'
    case 'Date': return 'date'
    case 'Select': return 'select'
    case 'Money': return 'money'
    case 'Quantity': return 'quantity'
    case 'Decimal': return 'decimal'
    case 'Table': return 'table'
    default: return 'input'
  }
}

function normalizeRoundingMode(value: unknown): NonNullable<RuntimeCalculation['roundingMode']> {
  const supported: NonNullable<RuntimeCalculation['roundingMode']>[] = [
    'HALF_UP', 'HALF_EVEN', 'DOWN', 'UP', 'CEILING', 'FLOOR',
  ]
  if (value === undefined || value === null) return 'HALF_UP'
  if (typeof value === 'string' && supported.includes(value as NonNullable<RuntimeCalculation['roundingMode']>)) {
    return value as NonNullable<RuntimeCalculation['roundingMode']>
  }
  throw new Error('不支持的金额舍入规则：' + String(value))
}

function normalizeCalculation(value: unknown): RuntimeCalculation | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (raw.operation === 'multiply' && Array.isArray(raw.fields) && raw.fields.length >= 2 &&
      raw.fields.every(field => typeof field === 'string')) {
    return {
      operation: 'multiply',
      fields: raw.fields as string[],
      precision: typeof raw.precision === 'number' ? Math.max(0, Math.min(6, Math.trunc(raw.precision))) : 2,
      roundingMode: normalizeRoundingMode(raw.roundingMode),
    }
  }
  if (raw.operation === 'sum' && typeof raw.table === 'string' && typeof raw.field === 'string') {
    return {
      operation: 'sum',
      table: raw.table,
      field: raw.field,
      precision: typeof raw.precision === 'number' ? Math.max(0, Math.min(6, Math.trunc(raw.precision))) : 2,
      roundingMode: normalizeRoundingMode(raw.roundingMode),
    }
  }
  return undefined
}

function normalizeLinkFilters(value: unknown): RuntimeField['filters'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const filters: NonNullable<RuntimeField['filters']> = {}
  for (const [key, filter] of Object.entries(value as Record<string, unknown>)) {
    if (typeof filter === 'string') filters[key] = filter
    else if (filter && typeof filter === 'object' && typeof (filter as Record<string, unknown>).field === 'string') {
      filters[key] = { field: String((filter as Record<string, unknown>).field) }
    }
  }
  return filters
}

function normalizeFetchFrom(value: unknown): RuntimeField['fetchFrom'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.linkField !== 'string' || !raw.linkField ||
      typeof raw.sourceField !== 'string' || !raw.sourceField) return undefined
  return { linkField: raw.linkField, sourceField: raw.sourceField }
}

function normalizeField(value: Record<string, unknown>, childFields?: unknown[]): RuntimeField {
  return {
    name: String(value.name ?? ''),
    label: typeof value.label === 'string' ? value.label : undefined,
    type: runtimeFieldType(value.type),
    required: value.required === true,
    minLength: typeof value.minLength === 'number' ? Math.max(0, Math.trunc(value.minLength)) : undefined,
    maxLength: typeof value.maxLength === 'number' ? Math.max(0, Math.trunc(value.maxLength)) : undefined,
    placeholder: typeof value.placeholder === 'string' ? value.placeholder : undefined,
    pattern: typeof value.pattern === 'string' ? value.pattern : undefined,
    readOnly: value.readOnly === true,
    readOnlyAfterCreate: value.readOnlyAfterCreate === true,
    createReadOnly: value.createReadOnly === true,
    unique: value.unique === true,
    target: typeof value.target === 'string' ? value.target : undefined,
    showIdentifier: value.showIdentifier === true,
    showOptionDescription: typeof value.showOptionDescription === 'boolean' ? value.showOptionDescription : undefined,
    filters: normalizeLinkFilters(value.filters),
    fetchFrom: normalizeFetchFrom(value.fetchFrom),
    dictionary: typeof value.dictionary === 'string' ? value.dictionary : undefined,
    defaultValue: value.defaultValue,
    options: Array.isArray(value.options) ? value.options.map(String) : [],
    childFields: childFields?.map(child => normalizeField(child as Record<string, unknown>)),
    calculation: normalizeCalculation(value.calculation),
    precision: typeof value.precision === 'number' ? Math.max(0, Math.min(6, Math.trunc(value.precision))) : undefined,
    min: value.min === undefined || value.min === null ? undefined : String(value.min),
    max: value.max === undefined || value.max === null ? undefined : String(value.max),
    showStepper: value.showStepper === true,
  }
}

/** 依据字段类型和可配置精度生成明确的数字步进间隔。 */
export function numberInputStep(field?: Pick<RuntimeField, 'type' | 'precision' | 'showStepper'>): string | undefined {
  if (!field || !['money', 'quantity', 'decimal'].includes(field.type)) return undefined
  // 金额默认两位小数；数量 / 小数未配置精度时不擅自限制制造计量精度。
  // 明确启用原生 spinner 时，为无精度字段提供有效步长，避免 step="any" 导致步进不可用。
  if (field.precision === undefined) {
    if (field.type === 'money') return '0.01'
    return field.showStepper ? '1' : 'any'
  }
  return String(10 ** -field.precision)
}

function fieldNames(values: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(values) || values.length === 0) return fallback
  return values.filter((value): value is string => typeof value === 'string')
}

function inferIdentifierField(fields: RuntimeField[], explicit: unknown): string | undefined {
  if (typeof explicit === 'string' && explicit.length > 0) return explicit
  const candidates = fields.filter(field =>
    field.type === 'input' &&
    field.unique === true &&
    (field.name.endsWith('_no') || field.name.endsWith('_code')),
  )
  return candidates.length === 1 ? candidates[0]?.name : undefined
}

/** 列宽上下限按字段类型统一约束，自动估算和用户拖动共用同一边界。 */
export function listColumnWidthLimits(type: string): { min: number; max: number } {
  const bounds: Record<string, { min: number; max: number }> = {
    date: { min: 112, max: 148 },
    select: { min: 88, max: 144 },
    money: { min: 108, max: 164 },
    quantity: { min: 108, max: 156 },
    decimal: { min: 108, max: 156 },
    link: { min: 144, max: 280 },
    input: { min: 120, max: 320 },
    table: { min: 120, max: 200 },
  }
  return bounds[type] ?? { min: 120, max: 320 }
}

/** 根据表头和当前页内容估算列宽；固定类型边界，长文本不会无限撑宽。 */
export function inferListColumnWidth(field: Pick<RuntimeField, 'name' | 'label' | 'type'>, values: unknown[] = []): number {
  const limit = listColumnWidthLimits(field.type)
  const measure = (value: unknown) => Array.from(String(value ?? '')).reduce((width, character) =>
    width + (/[\u2e80-\u9fff\uf900-\ufaff]/.test(character) ? 13 : 7), 0)
  const contentWidth = Math.max(
    measure(field.label || field.name),
    ...values.map(measure),
  ) + 32
  return Math.max(limit.min, Math.min(limit.max, Math.ceil(contentWidth)))
}

/** 将规范 DocType JSON 转成 UI Runtime 使用的轻量视图模型，不复制业务规则。 */
export function normalizeMetadata(value: Record<string, unknown>): RuntimeDefinition {
  const children = Array.isArray(value.children) ? value.children as Record<string, unknown>[] : []
  const childFieldsByParent = new Map<string, unknown[]>(
    children.map(child => [
      String(child.parentField ?? ''),
      Array.isArray(child.fields) ? child.fields : [],
    ]),
  )
  const rawFields = Array.isArray(value.fields) ? value.fields as Record<string, unknown>[] : []
  const fields = rawFields.map(field => normalizeField(field, childFieldsByParent.get(String(field.name ?? ''))))
  const views = value.views && typeof value.views === 'object' ? value.views as Record<string, unknown> : {}
  const list = views.list && typeof views.list === 'object' ? views.list as Record<string, unknown> : {}
  const form = views.form && typeof views.form === 'object' ? views.form as Record<string, unknown> : {}
  const statusField = typeof form.statusField === 'string' ? form.statusField : undefined
  const rawSections = Array.isArray(form.sections) ? form.sections as Record<string, unknown>[] : []
  const rawListFields = Array.isArray(list.fields) ? list.fields : []
  const defaultListFields = fields.filter(field => field.type !== 'table').map(field => field.name)
  const listColumns = fieldNames(rawListFields, defaultListFields)
  const pinnedColumns = fieldNames(list.pinnedColumns)
  const sections = rawSections.length
    ? rawSections.map(section => {
        const sectionFields = fieldNames(section.fields)
        const primaryFields = new Set(sectionFields)
        const moreFields = [...new Set(fieldNames(section.moreFields))].filter(name => !primaryFields.has(name))
        return {
          label: typeof section.label === 'string' ? section.label : '基本信息',
          fields: sectionFields,
          moreFields,
        }
      }).filter(section => section.fields.length > 0 || section.moreFields.length > 0)
    : fields.length ? [{ label: '基本信息', fields: fields.map(field => field.name), moreFields: [] }] : []
  const actions: RuntimeListAction[] = Array.isArray(list.actions)
    ? list.actions.flatMap(item => {
        if (!item || typeof item !== 'object') return []
        const action = item as Record<string, unknown>
        if (typeof action.name !== 'string' || typeof action.label !== 'string') return []
        const condition = action.visibleWhen && typeof action.visibleWhen === 'object'
          ? action.visibleWhen as Record<string, unknown>
          : undefined
        const confirmation = action.confirmation && typeof action.confirmation === 'object'
          ? action.confirmation as Record<string, unknown>
          : undefined
        return [{
          name: action.name,
          label: action.label,
          visibleWhen: condition && typeof condition.field === 'string'
            ? {
                field: condition.field,
                equals: typeof condition.equals === 'string' ? condition.equals : undefined,
                values: Array.isArray(condition.values) ? condition.values.filter((value): value is string => typeof value === 'string') : undefined,
              }
            : undefined,
          confirmation: confirmation && typeof confirmation.title === 'string' && typeof confirmation.description === 'string'
            ? {
                title: confirmation.title,
                description: confirmation.description,
                confirmLabel: typeof confirmation.confirmLabel === 'string' ? confirmation.confirmLabel : undefined,
                tone: confirmation.tone === 'danger' ? 'danger' : 'primary',
              }
            : undefined,
        }]
      })
    : []
  const formFields = sections.flatMap(section => [...section.fields, ...section.moreFields])
  return {
    doctype: String(value.doctype ?? ''),
    label: typeof value.label === 'string' ? value.label : undefined,
    displayField: typeof value.displayField === 'string' ? value.displayField : undefined,
    canCreate: value.canCreate === true,
    quickEntryFields: value.quickEntry && typeof value.quickEntry === 'object' &&
      Array.isArray((value.quickEntry as Record<string, unknown>).fields)
      ? ((value.quickEntry as Record<string, unknown>).fields as unknown[]).filter((name): name is string => typeof name === 'string')
      : [],
    identifierField: inferIdentifierField(fields, value.identifierField),
    fields: fields.map(field => field.name === statusField ? { ...field, readOnly: true } : field),
    list: {
      columns: listColumns,
      pinnedColumns,
      filters: fieldNames(list.filters, listColumns),
      sort: fieldNames(list.sort, [...listColumns, 'modified_at']),
      search: fieldNames(
        list.search && typeof list.search === 'object' && !Array.isArray(list.search)
          ? (list.search as Record<string, unknown>).fields
          : list.search,
        listColumns,
      ),
      defaultSearchField: list.search && typeof list.search === 'object' && !Array.isArray(list.search) &&
        typeof (list.search as Record<string, unknown>).defaultField === 'string'
        ? String((list.search as Record<string, unknown>).defaultField)
        : undefined,
      quickFilters: Array.isArray(list.quickFilters)
        ? list.quickFilters.filter((item): item is string => typeof item === 'string')
        : [],
      actions,
    },
    form: {
      fields: formFields,
      sections,
      statusField,
      editableValues: fieldNames(form.editableValues),
    },
  }
}
