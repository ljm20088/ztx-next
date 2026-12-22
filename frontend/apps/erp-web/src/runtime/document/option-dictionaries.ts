import optionLabels from './dictionaries/option-labels.zh-CN.json'

type DictionaryName = keyof typeof optionLabels

/**
 * Translate a stable option code through the shared application dictionary.
 * Unknown dictionaries / values intentionally fall back to the stored code.
 */
export function getOptionLabel(dictionary: string | undefined, value: unknown): string {
  const code = String(value ?? '')
  if (!dictionary || !code) return code
  const entries = optionLabels[dictionary as DictionaryName] as Record<string, string> | undefined
  return entries?.[code] ?? code
}

export function getFieldOptionOptions(
  dictionary: string | undefined,
  values: string[] = [],
): Array<{ value: string; label: string }> {
  return values.map(value => ({ value, label: getOptionLabel(dictionary, value) }))
}
