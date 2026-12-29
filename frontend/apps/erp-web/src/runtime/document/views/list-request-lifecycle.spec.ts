import { describe, expect, it } from 'vitest'
import { createListRequestLifecycle } from './list-request-lifecycle'

describe('list-request-lifecycle', () => {
  it('仅允许最新请求提交结果', () => {
    // Given 同一列表先后发起两个读取请求
    const lifecycle = createListRequestLifecycle()
    const first = lifecycle.begin()
    // When 第二个请求开始后第一个请求才返回
    const second = lifecycle.begin()
    // Then 仅第二个请求仍然有效
    expect(lifecycle.isCurrent(first)).toBe(false)
    expect(lifecycle.isCurrent(second)).toBe(true)
  })

  it('列表离开活动状态后使未完成请求失效', () => {
    // Given 列表存在一个尚未返回的请求
    const lifecycle = createListRequestLifecycle()
    const request = lifecycle.begin()
    // When 列表离开活动状态
    lifecycle.invalidate()
    // Then 旧请求不能再提交数据
    expect(lifecycle.isCurrent(request)).toBe(false)
  })

  it('重新激活列表时新请求不受旧请求影响', () => {
    // Given 列表离开后旧请求已失效
    const lifecycle = createListRequestLifecycle()
    const oldRequest = lifecycle.begin()
    lifecycle.invalidate()
    // When 列表重新激活并发起读取
    const activeRequest = lifecycle.begin()
    // Then 新请求有效且旧请求仍然无效
    expect(lifecycle.isCurrent(oldRequest)).toBe(false)
    expect(lifecycle.isCurrent(activeRequest)).toBe(true)
  })
})
