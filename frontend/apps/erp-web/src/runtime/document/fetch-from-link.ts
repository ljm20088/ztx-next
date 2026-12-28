type FetchRecord = Record<string, unknown>

export type FetchFromLinkMapping = {
  name: string
  readOnly?: boolean
}

export type FetchFromLinkBehaviorOptions = {
  getDocumentGeneration: () => number
  onError?: (cause: unknown) => void
}

export function createFetchFromLinkBehavior(options: FetchFromLinkBehaviorOptions) {
  const requestGenerations = new Map<string, number>()
  const manualGenerations = new WeakMap<FetchRecord, Map<string, number>>()
  const automaticValues = new Map<string, { record: FetchRecord; values: Map<string, unknown> }>()

  function manualGeneration(record: FetchRecord, fieldName: string) {
    return manualGenerations.get(record)?.get(fieldName) ?? 0
  }

  function markManual(record: FetchRecord, fieldName: string) {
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

  function invalidate(key: string) {
    requestGenerations.set(key, (requestGenerations.get(key) ?? 0) + 1)
  }

  function clearAutomatic(key: string, record: FetchRecord) {
    invalidate(key)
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

  async function fetch(
    key: string,
    record: FetchRecord,
    linkField: string,
    linkValue: string,
    mappings: FetchFromLinkMapping[],
    fetchValues: () => Promise<Record<string, unknown>>,
  ) {
    const generation = (requestGenerations.get(key) ?? 0) + 1
    const documentGeneration = options.getDocumentGeneration()
    requestGenerations.set(key, generation)
    const manualAtStart = new Map(mappings.map(mapping => [
      mapping.name,
      manualGeneration(record, mapping.name),
    ]))
    try {
      const result = await fetchValues()
      if (requestGenerations.get(key) !== generation ||
          options.getDocumentGeneration() !== documentGeneration ||
          String(record[linkField] ?? '') !== linkValue) return

      const previous = automaticValues.get(key)
      const nextValues = new Map(previous?.record === record ? previous.values : [])
      for (const mapping of mappings) {
        if (mapping.readOnly ||
            manualGeneration(record, mapping.name) !== manualAtStart.get(mapping.name)) continue
        const currentValue = record[mapping.name]
        const previousAutomaticValue = previous?.record === record &&
          previous.values.has(mapping.name) &&
          sameValue(currentValue, previous.values.get(mapping.name))
        if (!empty(currentValue) && !previousAutomaticValue) {
          nextValues.delete(mapping.name)
          continue
        }
        const fetchedValue = result[mapping.name] ?? ''
        record[mapping.name] = fetchedValue
        nextValues.set(mapping.name, fetchedValue)
      }
      if (nextValues.size > 0) automaticValues.set(key, { record, values: nextValues })
      else automaticValues.delete(key)
    } catch (cause) {
      if (requestGenerations.get(key) === generation &&
          options.getDocumentGeneration() === documentGeneration) options.onError?.(cause)
    }
  }

  function invalidatePrefix(prefix: string) {
    for (const key of requestGenerations.keys()) if (key.startsWith(prefix)) invalidate(key)
    for (const key of automaticValues.keys()) if (key.startsWith(prefix)) automaticValues.delete(key)
  }

  function reset() {
    for (const key of requestGenerations.keys()) invalidate(key)
    automaticValues.clear()
  }

  return { fetch, markManual, clearAutomatic, invalidate, invalidatePrefix, reset }
}
