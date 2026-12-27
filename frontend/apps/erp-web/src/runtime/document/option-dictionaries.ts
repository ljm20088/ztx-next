import { reactive } from 'vue'
import { documentClient, type DictionaryDocumentClient, type DocumentRecord } from './document-client'

export type DictionaryOption = { value: string; label: string; disabled?: boolean }

const optionRequests = new Map<string, Promise<DictionaryOption[]>>()
const optionGenerations = new Map<string, number>()
const resolvedOptions = reactive(new Map<string, DictionaryOption[]>())
const resolvedLabels = reactive(new Map<string, Map<string, string>>())

function cacheKey(dictionary: string, scopeKey: string) {
  return scopeKey + ':' + dictionary
}

/**
 * Read dictionaries through the Document Runtime of the same trusted scope.
 * Platform and tenant dictionaries intentionally use separate caches and clients.
 */
export function loadOptionDictionary(
  dictionary: string,
  source: DictionaryDocumentClient = documentClient,
): Promise<DictionaryOption[]> {
  const code = dictionary.trim()
  if (!code) return Promise.resolve([])
  const key = cacheKey(code, source.scopeKey)
  const cached = optionRequests.get(key)
  if (cached) return cached
  const generation = optionGenerations.get(key) ?? 0

  const request = (async () => {
    const result = await source.list('Option Dictionary', {
      page: 1,
      pageSize: 100,
      search: code,
      searchFields: ['dictionary_code'],
    })
    if ((optionGenerations.get(key) ?? 0) !== generation) return loadOptionDictionary(code, source)
    const record = result.items.find(item => String(item.dictionary_code ?? '') === code)
    if (!record?.id) return []
    const detail = await source.get('Option Dictionary', String(record.id))
    if ((optionGenerations.get(key) ?? 0) !== generation) return loadOptionDictionary(code, source)
    const rows = Array.isArray(detail.items) ? detail.items as DocumentRecord[] : []
    const options = rows
      .map(item => ({
        value: String(item.value ?? ''),
        label: String(item.label ?? item.value ?? ''),
        disabled: String(item.status ?? 'Active') === 'Disabled',
      }))
      .filter(item => item.value.length > 0)
    resolvedOptions.set(key, options)
    resolvedLabels.set(key, new Map(options.map(item => [item.value, item.label])))
    return options
  })()
  optionRequests.set(key, request)
  void request.catch(() => {
    if (optionRequests.get(key) === request) optionRequests.delete(key)
  })
  return request
}

export async function loadFieldOptionDictionaries(
  fields: Array<{
    dictionary?: string
    childFields?: Array<{ dictionary?: string }>
  }>,
  source: DictionaryDocumentClient = documentClient,
): Promise<void> {
  const dictionaries = new Set<string>()
  for (const field of fields) {
    if (field.dictionary) dictionaries.add(field.dictionary)
    for (const child of field.childFields ?? []) {
      if (child.dictionary) dictionaries.add(child.dictionary)
    }
  }
  await Promise.all([...dictionaries].map(code => loadOptionDictionary(code, source)))
}

/** Return a localized label when the dictionary in the requested scope is loaded. */
export function getOptionLabel(dictionary: string | undefined, value: unknown, scopeKey = 'tenant'): string {
  const code = String(value ?? '')
  if (!dictionary || !code) return code
  return resolvedLabels.get(cacheKey(dictionary, scopeKey))?.get(code) ?? code
}

/** Preserve stored business codes; only the user-facing option label is localized. */
export function getFieldOptionOptions(
  dictionary: string | undefined,
  values: string[] = [],
  settings: { includeDisabled?: boolean } = {},
  scopeKey = 'tenant',
): DictionaryOption[] {
  if (dictionary) {
    const options = resolvedOptions.get(cacheKey(dictionary, scopeKey)) ?? []
    // Disabled values cannot be assigned to new / edited records, but remain
    // selectable in filters so users can find historical documents carrying them.
    return settings.includeDisabled
      ? options.map(option => ({ value: option.value, label: option.label }))
      : options
  }
  return values.map(value => ({ value, label: value }))
}

/** A dictionary was edited; force the next activation in the same scope to read its latest items. */
export function invalidateOptionDictionaries(dictionary?: string, scopeKey = 'tenant'): void {
  const keys = dictionary
    ? [cacheKey(dictionary, scopeKey)]
    : [...new Set([
        ...optionRequests.keys(),
        ...resolvedOptions.keys(),
        ...resolvedLabels.keys(),
      ])].filter(key => key.startsWith(scopeKey + ':'))
  for (const key of keys) {
    optionGenerations.set(key, (optionGenerations.get(key) ?? 0) + 1)
    optionRequests.delete(key)
    resolvedOptions.delete(key)
    resolvedLabels.delete(key)
  }
}
