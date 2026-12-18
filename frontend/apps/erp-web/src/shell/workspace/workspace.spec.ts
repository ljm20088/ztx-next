import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace'

describe('工作区标签', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('分别维护平台和企业标签，不混合两种身份的工作区', () => {
    // Given 企业工作区默认只有不可关闭的首页标签
    const store = useWorkspaceStore()
    expect(store.tabs).toHaveLength(1)

    // When 企业用户打开功能，再切换到平台工作区
    store.openTab({ path: '/developer/forms', title: '表单设计器', closable: true })
    store.setMode('platform')

    // Then 平台工作区显示自己的固定首页标签
    expect(store.tabs).toEqual([{ path: '/platform/admin', title: '平台概览', closable: false }])

    // When 平台管理员打开租户管理，再切回企业工作区
    store.openTab({ path: '/platform/tenants', title: '租户管理', closable: true })
    store.setMode('tenant')

    // Then 企业标签仍然独立保留，平台标签不会混入企业工作区
    expect(store.tabs.map(tab => tab.path)).toEqual(['/workspace', '/developer/forms'])
    expect(store.activePath).toBe('/developer/forms')

    // When 返回平台工作区并关闭当前标签
    store.setMode('platform')
    store.closeTab('/platform/tenants')

    // Then 平台工作区回到不可关闭的概览标签
    expect(store.activePath).toBe('/platform/admin')
    expect(store.tabs[0]?.closable).toBe(false)
  })

  it('保存新建单据后按规范化路由路径原位迁移标签，不产生重复标签', () => {
    const store = useWorkspaceStore()
    store.openTab({ path: '/developer/lists/PurchaseOrder', title: '元数据列表', closable: true })
    store.openTab({ path: '/developer/documents/PurchaseOrder', title: '元数据单据', closable: true })
    store.replaceTabPath('/developer/documents/PurchaseOrder', '/developer/documents/PurchaseOrder/record-1')

    expect(store.tabs.map(tab => tab.path)).toEqual([
      '/workspace',
      '/developer/lists/PurchaseOrder',
      '/developer/documents/PurchaseOrder/record-1',
    ])
    expect(store.activePath).toBe('/developer/documents/PurchaseOrder/record-1')
    expect(store.tabs.filter(tab => tab.title === '元数据单据')).toHaveLength(1)
  })

  it('在单据标签上维护脏状态，并在新建单据转为已保存单据时保留状态', () => {
    const store = useWorkspaceStore()
    store.openTab({ path: '/developer/documents/purchase_order', title: '采购订单 · 新建', closable: true })
    store.setDirty('/developer/documents/purchase_order', true)
    expect(store.tabs.find(tab => tab.path === '/developer/documents/purchase_order')?.dirty).toBe(true)

    store.replaceTabPath('/developer/documents/purchase_order', '/developer/documents/purchase_order/order-1')
    expect(store.tabs.find(tab => tab.path === '/developer/documents/purchase_order/order-1')?.dirty).toBe(true)

    store.setDirty('/developer/documents/purchase_order/order-1', false)
    expect(store.tabs.find(tab => tab.path === '/developer/documents/purchase_order/order-1')?.dirty).toBe(false)
  })

  it('规范化路径匹配已有标签时只合并临时单据标签并保留列表等其他标签', () => {
    const store = useWorkspaceStore()
    store.openTab({ path: '/developer/lists/PurchaseOrder', title: '元数据列表', closable: true })
    store.openTab({ path: '/developer/documents/PurchaseOrder/record-1', title: '已有单据', closable: true })
    store.openTab({ path: '/developer/documents/PurchaseOrder', title: '新建单据', closable: true })
    store.replaceTabPath('/developer/documents/PurchaseOrder', '/developer/documents/PurchaseOrder/record-1')

    expect(store.tabs.map(tab => tab.path)).toEqual([
      '/workspace',
      '/developer/lists/PurchaseOrder',
      '/developer/documents/PurchaseOrder/record-1',
    ])
    expect(store.activePath).toBe('/developer/documents/PurchaseOrder/record-1')
    expect(store.tabs.filter(tab => tab.title.includes('单据'))).toHaveLength(1)
  })

  it('明确放弃关闭标签后只在该路径下一次激活时消费丢弃标记', () => {
    const store = useWorkspaceStore()
    const discardedPath = '/developer/documents/purchase_order/order-1'
    const untouchedPath = '/developer/documents/purchase_order/order-2'

    // Given 用户明确放弃并关闭第一张未保存单据
    store.markTabDiscarded(discardedPath)

    // When 对应表单实例重新激活
    expect(store.consumeTabDiscarded(discardedPath)).toBe(true)

    // Then 该标记只消费一次，其他单据路径不受影响
    expect(store.consumeTabDiscarded(discardedPath)).toBe(false)
    expect(store.consumeTabDiscarded(untouchedPath)).toBe(false)
  })

})
