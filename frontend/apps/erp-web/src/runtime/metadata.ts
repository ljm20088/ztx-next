export interface RuntimeField {
  name: string
  label?: string
  type: string
  required?: boolean
  readOnly?: boolean
  options?: string[]
  childFields?: RuntimeField[]
}

export interface RuntimeDefinition {
  doctype: string
  fields: RuntimeField[]
  list: { columns: string[]; filters: string[]; sort: string[] }
  form: { fields: string[] }
}

function runtimeFieldType(value: unknown): string {
  switch (String(value ?? 'Text')) {
    case 'Text': return 'input'
    case 'Link': return 'link'
    case 'Date': return 'date'
    case 'Select': return 'select'
    case 'Money': return 'money'
    case 'Quantity':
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
    options: Array.isArray(value.options) ? value.options.map(String) : [],
    childFields: childFields?.map(child => normalizeField(child as Record<string, unknown>)),
  }
}

/** Adapt canonical DocType JSON metadata to the view model consumed by the ERP UI. */
export function normalizeMetadata(value: Record<string, unknown>): RuntimeDefinition {
  const children = Array.isArray(value.children) ? value.children as Record<string, unknown>[] : []
  const childFieldsByParent = new Map<string, unknown[]>(
    children.map(child => [
      String(child.parentField ?? ''),
      Array.isArray(child.fields) ? child.fields : [],
    ]),
  )
  const fields = Array.isArray(value.fields) ? value.fields as Record<string, unknown>[] : []
  const views = value.views && typeof value.views === 'object' ? value.views as Record<string, unknown> : {}
  const list = views.list && typeof views.list === 'object' ? views.list as Record<string, unknown> : {}
  const form = views.form && typeof views.form === 'object' ? views.form as Record<string, unknown> : {}
  const sections = Array.isArray(form.sections) ? form.sections as Record<string, unknown>[] : []
  const columns = Array.isArray(list.fields) ? list.fields.map(String) : fields.map(field => String(field.name ?? ''))
  const formFields = sections.flatMap(section =>
    Array.isArray(section.fields) ? section.fields.map(String) : [],
  )
  return {
    doctype: String(value.doctype ?? ''),
    fields: fields.map(field => normalizeField(field, childFieldsByParent.get(String(field.name ?? '')))),
    list: { columns, filters: columns, sort: columns },
    form: { fields: formFields },
  }
}
