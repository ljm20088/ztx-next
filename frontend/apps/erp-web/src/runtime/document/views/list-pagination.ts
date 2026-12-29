/** 根据最新总数修正失效页码；返回 undefined 表示原页码仍然有效。 */
export function getCorrectedListPage(requestedPage: number, pageSize: number, total: number): number | undefined {
  const lastPage = pageSize === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize))
  return requestedPage > lastPage ? lastPage : undefined
}
