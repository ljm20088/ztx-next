import { reactive } from 'vue'
import { documentClient, type DocumentRecord } from './document-client'

export type DictionaryOption = { value: string; label: string; disabled?: boolean }

const optionRequests = new Map<string, Promise<DictionaryOption[]>>()
const optionGenerations = new Map<string, number>()
const resolvedOptions = reactive(new Map<string, DictionaryOption[]>())
const resolvedLabels = reactive(new Map<string, Map<string, string>>())

/**
 * Read tenant-maintained dictionaries through the same Document Runtime used by
 * ordinary DocTypes. The dictionary record and its option child table are edited
 * with the generic ListView / FormView; this module only caches display options.
 */
export function loadOptionDictionary(dictionary: string): Promise<DictionaryOption[]> {
  const code = dictionary.trim()
  if (!code) return Promise.resolve([])
  const cached = optionRequests.get(code)
  if (cached) return cached
  const generation = optionGenerations.get(code) ?? 0

  const request = (async () => {
    const result = await documentClient.list('Option Dictionary', {
      page: 1,
      pageSize: 100,
      search: code,
      searchFields: ['dictionary_code'],
    })
    if ((optionGenerations.get(code) ?? 0) !== generation) return loadOptionDictionary(code)
    const record = result.items.find(item => String(item.dictionary_code ?? '') === code)
    if (!record?.id) return []
    const detail = await documentClient.get('Option Dictionary', String(record.id))
    if ((optionGenerations.get(code) ?? 0) !== generation) return loadOptionDictionary(code)
    const rows = Array.isArray(detail.items) ? detail.items as DocumentRecord[] : []
    const options = rows
      .map(item => ({
        value: String(item.value ?? ''),
        label: String(item.label ?? item.value ?? ''),
        disabled: String(item.status ?? 'Active') === 'Disabled',
      }))
      .filter(item => item.value.length > 0)
    resolvedOptions.set(code, options)
    resolvedLabels.set(code, new Map(options.map(item => [item.value, item.label])))
    return options
  })()
  optionRequests.set(code, request)
  void request.catch(() => {
    if (optionRequests.get(code) === request) optionRequests.delete(code)
  })
  return request
}

export async function loadFieldOptionDictionaries(fields: Array<{
  dictionary?: string
  childFields?: Array<{ dictionary?: string }>
}>): Promise<void> {
  const dictionaries = new Set<string>()
  for (const field of fields) {
    if (field.dictionary) dictionaries.add(field.dictionary)
    for (const child of field.childFields ?? []) {
      if (child.dictionary) dictionaries.add(child.dictionary)
    }
  }
  await Promise.all([...dictionaries].map(loadOptionDictionary))
}

/** Return a localized label when the corresponding tenant dictionary is loaded. */
export function getOptionLabel(dictionary: string | undefined, value: unknown): string {
  const code = String(value ?? '')
  if (!dictionary || !code) return code
  return resolvedLabels.get(dictionary)?.get(code) ?? code
}

/** Preserve stored business codes; only the user-facing option label is localized. */
export function getFieldOptionOptions(
  dictionary: string | undefined,
  values: string[] = [],
  settings: { includeDisabled?: boolean } = {},
): DictionaryOption[] {
  if (dictionary) {
    const options = resolvedOptions.get(dictionary) ?? []
    // Disabled values cannot be assigned to new / edited records, but remain
    // selectable in filters so users can find historical documents carrying them.
    return settings.includeDisabled
      ? options.map(option => ({ value: option.value, label: option.label }))
      : options
  }
  return values.map(value => ({ value, label: value }))
}

/** A dictionary was edited; force the next form/list activation to read the latest items. */
export function invalidateOptionDictionaries(dictionary?: string): void {
  if (dictionary) {
    optionGenerations.set(dictionary, (optionGenerations.get(dictionary) ?? 0) + 1)
    optionRequests.delete(dictionary)
    resolvedOptions.delete(dictionary)
    resolvedLabels.delete(dictionary)
    return
  }
  const codes = new Set([
    ...optionRequests.keys(),
    ...resolvedOptions.keys(),
    ...resolvedLabels.keys(),
  ])
  for (const code of codes) optionGenerations.set(code, (optionGenerations.get(code) ?? 0) + 1)
  optionRequests.clear()
  resolvedOptions.clear()
  resolvedLabels.clear()
}
