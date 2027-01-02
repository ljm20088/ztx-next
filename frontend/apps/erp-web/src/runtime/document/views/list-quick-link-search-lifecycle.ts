/** 管理列表快速关联搜索的代次，防止过期候选结果写回当前列表。 */
export type ListQuickLinkSearchToken = number

export function createListQuickLinkSearchLifecycle() {
  const generations = new Map<string, number>()

  return {
    begin(field: string): ListQuickLinkSearchToken {
      const generation = (generations.get(field) ?? 0) + 1
      generations.set(field, generation)
      return generation
    },
    isCurrent(field: string, token: ListQuickLinkSearchToken): boolean {
      return generations.get(field) === token
    },
    invalidate(field: string): void {
      generations.set(field, (generations.get(field) ?? 0) + 1)
    },
    invalidateAll(): void {
      for (const field of generations.keys()) {
        generations.set(field, (generations.get(field) ?? 0) + 1)
      }
    },
  }
}
