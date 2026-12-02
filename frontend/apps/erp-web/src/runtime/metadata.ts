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
}

export interface RuntimeSection {
  label: string
  fields: string[]
}

export interface RuntimeDefinition {
  doctype: string
  label?: string
  fields: RuntimeField[]
  list: { columns: string[]; filters: string[]; sort: string[]; search: string[] }
  form: { fields: string[]; sections: RuntimeSection[] }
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
  }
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
  const listColumns = fieldNames(list.fields, fields.map(field => field.name))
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
      filters: fieldNames(list.filters, listColumns),
      sort: fieldNames(list.sort, listColumns),
      search: fieldNames(list.search, listColumns),
    },
    form: { fields: formFields, sections },
  }
}
