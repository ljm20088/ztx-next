export interface RuntimeCalculation {
  operation: 'multiply' | 'sum'
  fields?: string[]
  table?: string
  field?: string
  precision?: number
}

export interface RuntimeField {
  name: string
  label?: string
  type: string
  required?: boolean
  readOnly?: boolean
  target?: string
  defaultValue?: unknown
  options?: string[]
  childFields?: RuntimeField[]
  calculation?: RuntimeCalculation
  precision?: number
  min?: string
  max?: string
  showStepper?: boolean
}

export interface RuntimeSection {
  label: string
  fields: string[]
}

export interface RuntimeQuickFilter {
  field: string
  label?: string
  placeholder?: string
  width?: number
}

export interface RuntimeListColumn {
  field: string
  width?: number
  minWidth?: number
  maxWidth?: number
  pinned?: boolean
}

export interface RuntimeDefinition {
  doctype: string
  label?: string
  fields: RuntimeField[]
  list: {
    columns: string[]
    primaryField?: string
    pinnedColumns: string[]
    columnOptions: Record<string, RuntimeListColumn>
    filters: string[]
    sort: string[]
    search: string[]
    defaultSearchField?: string
    quickFilters: RuntimeQuickFilter[]
  }
  form: { fields: string[]; sections: RuntimeSection[]; statusField?: string; editableValues: string[]; statusLabels: Record<string, string> }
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

function normalizeCalculation(value: unknown): RuntimeCalculation | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (raw.operation === 'multiply' && Array.isArray(raw.fields) && raw.fields.length >= 2 &&
      raw.fields.every(field => typeof field === 'string')) {
    return {
      operation: 'multiply',
      fields: raw.fields as string[],
      precision: typeof raw.precision === 'number' ? Math.max(0, Math.min(8, raw.precision)) : 2,
    }
  }
  if (raw.operation === 'sum' && typeof raw.table === 'string' && typeof raw.field === 'string') {
    return {
      operation: 'sum',
      table: raw.table,
      field: raw.field,
      precision: typeof raw.precision === 'number' ? Math.max(0, Math.min(8, raw.precision)) : 2,
    }
  }
  return undefined
}

function normalizeField(value: Record<string, unknown>, childFields?: unknown[]): RuntimeField {
  return {
    name: String(value.name ?? ''),
    label: typeof value.label === 'string' ? value.label : undefined,
    type: runtimeFieldType(value.type),
    required: value.required === true,
    readOnly: value.readOnly === true,
    target: typeof value.target === 'string' ? value.target : undefined,
    defaultValue: value.defaultValue,
    options: Array.isArray(value.options) ? value.options.map(String) : [],
    childFields: childFields?.map(child => normalizeField(child as Record<string, unknown>)),
    calculation: normalizeCalculation(value.calculation),
    precision: typeof value.precision === 'number' ? Math.max(0, Math.min(8, Math.trunc(value.precision))) : undefined,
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
  if (!Array.isArray(values)) return fallback
  return values.map(value => {
    if (typeof value === 'string') return value
    if (value && typeof value === 'object' && 'field' in value) return String((value as Record<string, unknown>).field)
    return ''
  }).filter(Boolean)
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
  const rawSections = Array.isArray(form.sections) ? form.sections as Record<string, unknown>[] : []
  const rawListFields = Array.isArray(list.fields) ? list.fields : []
  const listColumns = fieldNames(rawListFields, fields.map(field => field.name))
  const columnOptions: Record<string, RuntimeListColumn> = {}
  for (const item of rawListFields) {
    if (!item || typeof item !== 'object' || !('field' in item)) continue
    const option = item as Record<string, unknown>
    const field = String(option.field)
    columnOptions[field] = {
      field,
      width: typeof option.width === 'number' ? option.width : undefined,
      minWidth: typeof option.minWidth === 'number' ? option.minWidth : undefined,
      maxWidth: typeof option.maxWidth === 'number' ? option.maxWidth : undefined,
      pinned: option.pinned === true,
    }
  }
  const inferredPinnedColumns = rawListFields
    .filter(item => !!item && typeof item === 'object' && (item as Record<string, unknown>).pinned === true)
    .map(item => String((item as Record<string, unknown>).field))
  const pinnedColumns = fieldNames(list.pinnedColumns, inferredPinnedColumns)
  if (listColumns.includes('name') && !fields.some(field => field.name === 'name')) {
    fields.unshift({ name: 'name', label: '单据编号', type: 'input', readOnly: true })
  }
  const sections = rawSections.map(section => ({
    label: typeof section.label === 'string' ? section.label : '基本信息',
    fields: fieldNames(section.fields),
  })).filter(section => section.fields.length > 0)
  const formFields = sections.flatMap(section => section.fields)
  return {
    doctype: String(value.doctype ?? ''),
    label: typeof value.label === 'string' ? value.label : undefined,
    fields,
    list: {
      columns: listColumns,
      primaryField: typeof list.primaryField === 'string' ? list.primaryField : undefined,
      pinnedColumns,
      columnOptions,
      filters: fieldNames(list.filters, listColumns),
      sort: fieldNames(list.sort, listColumns),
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
      quickFilters: Array.isArray(list.quickFilters) ? list.quickFilters.flatMap(item => {
        if (!item || typeof item !== 'object') return []
        const option = item as Record<string, unknown>
        if (typeof option.field !== 'string') return []
        return [{
          field: option.field,
          label: typeof option.label === 'string' ? option.label : undefined,
          placeholder: typeof option.placeholder === 'string' ? option.placeholder : undefined,
          width: typeof option.width === 'number' ? Math.max(120, Math.min(360, option.width)) : undefined,
        }]
      }) : [],
    },
    form: {
      fields: formFields,
      sections,
      statusField: typeof form.statusField === 'string' ? form.statusField : undefined,
      editableValues: fieldNames(form.editableValues),
      statusLabels: form.statusLabels && typeof form.statusLabels === 'object' ? form.statusLabels as Record<string, string> : {},
    },
  }
}
