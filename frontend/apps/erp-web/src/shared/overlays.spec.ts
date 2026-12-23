import { afterEach, describe, expect, it } from 'vitest'
import {
  confirmAction,
  dismissNotification,
  notify,
  settleConfirmation,
  useOverlayState,
} from './overlays'

afterEach(() => {
  const state = useOverlayState()
  for (const item of [...state.confirmations]) settleConfirmation(item.id, false)
  for (const item of [...state.notifications]) dismissNotification(item.id)
})

describe('global overlay state', () => {
  // 场景：并发触发的确认请求必须按顺序处理，不能覆盖前一个 Promise。
  it('按顺序排队并分别解析确认结果', async () => {
    // Given 两个业务动作几乎同时请求用户确认。
    const first = confirmAction({ title: '关闭采购订单？', description: '未保存修改将丢失。' })
    const second = confirmAction({ title: '离开当前页面？', description: '当前内容尚未保存。' })
    const state = useOverlayState()

    // When 用户先确认第一个请求。
    const firstId = state.confirmations[0]!.id
    settleConfirmation(firstId, true)

    // Then 第一个 Promise 得到 true，第二个请求仍在队列中等待。
    await expect(first).resolves.toBe(true)
    expect(state.confirmations).toHaveLength(1)
    expect(state.confirmations[0]?.title).toBe('离开当前页面？')

    // When 用户取消第二个请求。
    settleConfirmation(state.confirmations[0]!.id, false)

    // Then 第二个 Promise 独立得到 false。
    await expect(second).resolves.toBe(false)
    expect(state.confirmations).toHaveLength(0)
  })

  // 场景：连续通知应限制堆积数量，并可按 ID 关闭。
  it('保留最近四条通知并支持单条关闭', () => {
    // Given 用户连续触发五条通知。
    const ids = Array.from({ length: 5 }, (_, index) => notify({ title: `通知 ${index + 1}` }))
    const state = useOverlayState()

    // When 通知进入全局队列。
    // Then 只保留最近四条，且可按 ID 关闭指定通知。
    expect(state.notifications.map(item => item.title)).toEqual(['通知 2', '通知 3', '通知 4', '通知 5'])
    dismissNotification(ids[2]!)
    expect(state.notifications.map(item => item.title)).toEqual(['通知 2', '通知 4', '通知 5'])
  })
})
