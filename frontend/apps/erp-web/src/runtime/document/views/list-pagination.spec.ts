import { describe, expect, it } from 'vitest'
import { getCorrectedListPage } from './list-pagination'

describe('list-pagination', () => {
  it('总数减少导致当前页越界时回退到最后一页', () => {
    // Given 当前页码已超过服务端最新数据的最后一页
    const requestedPage = 5
    const pageSize = 20
    const total = 41
    // When 计算有效页码
    const correctedPage = getCorrectedListPage(requestedPage, pageSize, total)
    // Then 回退到最后一页且不触发额外的加载生命周期
    expect(correctedPage).toBe(3)
  })

  it('当前页仍有效时不产生分页修正', () => {
    // Given 当前页码仍在最新数据范围内
    const requestedPage = 2
    const pageSize = 20
    const total = 41
    // When 计算有效页码
    const correctedPage = getCorrectedListPage(requestedPage, pageSize, total)
    // Then 保留当前页码
    expect(correctedPage).toBeUndefined()
  })

  it('全部显示模式始终使用第一页', () => {
    // Given 列表使用全部显示模式且请求页码不是第一页
    const requestedPage = 4
    const pageSize = 0
    const total = 125
    // When 计算有效页码
    const correctedPage = getCorrectedListPage(requestedPage, pageSize, total)
    // Then 修正为第一页
    expect(correctedPage).toBe(1)
  })

  it('空结果集至少保留第一页', () => {
    // Given 服务端返回空结果集
    const requestedPage = 2
    const pageSize = 20
    const total = 0
    // When 计算有效页码
    const correctedPage = getCorrectedListPage(requestedPage, pageSize, total)
    // Then 回退到第一页
    expect(correctedPage).toBe(1)
  })
})
