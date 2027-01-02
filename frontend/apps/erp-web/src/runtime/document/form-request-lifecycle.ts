export type FormRequestToken = {
  documentGeneration: number
  key: string
  requestGeneration: number
}

/**
 * Tracks asynchronous form requests against both the active document and the
 * individual request key. A response from a previous document must never
 * update the current form, even when the same field is searched again.
 */
export class FormRequestLifecycle {
  private documentGeneration = 0
  private readonly requestGenerations = new Map<string, number>()

  beginDocument(): number {
    this.documentGeneration += 1
    this.requestGenerations.clear()
    return this.documentGeneration
  }

  begin(key: string): FormRequestToken {
    const requestGeneration = (this.requestGenerations.get(key) ?? 0) + 1
    this.requestGenerations.set(key, requestGeneration)
    return {
      documentGeneration: this.documentGeneration,
      key,
      requestGeneration,
    }
  }

  isCurrent(token: FormRequestToken): boolean {
    return token.documentGeneration === this.documentGeneration &&
      this.requestGenerations.get(token.key) === token.requestGeneration
  }

  invalidate(key: string): void {
    this.requestGenerations.set(key, (this.requestGenerations.get(key) ?? 0) + 1)
  }

  invalidatePrefix(prefix: string): void {
    for (const key of this.requestGenerations.keys()) {
      if (key.startsWith(prefix)) this.invalidate(key)
    }
  }
}

import { toRaw } from 'vue'

/**
 * Gives each in-memory detail row a stable key without adding runtime identity
 * to the business document or its persistence payload.
 */
export function createDetailRowKey() {
  const keys = new WeakMap<object, string>()
  let nextKey = 0
  return (row: object): string => {
    // Vue reactive arrays expose proxies; use the underlying row so identity remains stable.
    const identity = toRaw(row)
    let key = keys.get(identity)
    if (!key) {
      key = 'row-' + (++nextKey)
      keys.set(identity, key)
    }
    return key
  }
}
