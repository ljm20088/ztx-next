/** 管理列表异步读取请求的代次，阻止过期响应提交状态。 */
export type ListRequestToken = number

export function createListRequestLifecycle() {
  let generation = 0

  return {
    begin(): ListRequestToken {
      generation += 1
      return generation
    },
    isCurrent(token: ListRequestToken): boolean {
      return token === generation
    },
    invalidate(): void {
      generation += 1
    },
  }
}
