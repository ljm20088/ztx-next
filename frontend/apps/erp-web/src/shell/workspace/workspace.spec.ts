import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace'

describe('工作区标签', () => {
  beforeEach(() => {
    window.sessionStorage.removeItem('ztx:workspace-session:v1')
    setActivePinia(createPinia())
  })

  it('一次性凭据只在应用内存中按目标标签交接并且只消费一次', async () => {
    const store = useWorkspaceStore()
    const targetPath = '/platform/tenants/tenant-1'
    const credential = { label: '租户管理员一次性初始化凭据', value: 'one-time-secret' }

    // Given 创建租户后，服务端返回一次性初始化凭据。
    store.handoffOneTimeCredential(targetPath, credential)
    await nextTick()

    // When 工作区切换到保存后的租户详情标签并读取凭据。
    expect(store.consumeOneTimeCredential(targetPath)).toEqual(credential)

    // Then 凭据只允许读取一次，且不会写入可恢复的工作区会话。
    expect(store.consumeOneTimeCredential(targetPath)).toBeNull()
    expect(window.sessionStorage.getItem('ztx:workspace-session:v1') ?? '').not.toContain('one-time-secret')
  })

  it('工作区标签切换时保留列表选择，但不把业务记录写入持久化会话', async () => {
    // Given 列表中已有一条被选中的采购订单。
    const store = useWorkspaceStore()
    const selectedRows = [{ id: 'order-1', purchase_order_no: 'PO260001' }]
    store.setListSelection('purchase_order:tenant', selectedRows)

    // When 读取工作区中的选择并修改返回数组。
    const restoredSelection = store.getListSelection('purchase_order:tenant')
    restoredSelection.pop()
    await nextTick()

    // Then 选择按记录 ID 保留在当前应用内存中，调用方不能通过返回数组修改 Store。
    expect(store.getListSelection('purchase_order:tenant')).toEqual(selectedRows)
    const session = JSON.parse(window.sessionStorage.getItem('ztx:workspace-session:v1') ?? '{}')
    expect(JSON.stringify(session)).not.toContain('PO260001')

    // When 模拟浏览器刷新并重建工作区 Store。
    setActivePinia(createPinia())
    const refreshed = useWorkspaceStore()

    // Then 业务记录选择不会写入可恢复会话，刷新后不恢复旧选择。
    expect(refreshed.getListSelection('purchase_order:tenant')).toEqual([])
  })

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

  it('浏览器刷新后恢复工作区标签、激活页和列表状态，但不恢复未保存标记', async () => {
    // Given 用户打开两个业务页面并设置列表查询状态，其中一个标签曾有未保存修改。
    const store = useWorkspaceStore()
    store.openTab({ path: '/developer/lists/PurchaseOrder', title: '采购订单', closable: true })
    store.openTab({ path: '/developer/documents/PurchaseOrder/PO-1', title: 'PO-1 属性', closable: true })
    store.setDirty('/developer/documents/PurchaseOrder/PO-1', true)
    store.setListState('PurchaseOrder', {
      quickFilterValues: { status: 'Open' },
      quickLinkLabels: {},
      filters: [],
      appliedFilters: [],
      sortField: 'modified',
      sortDirection: 'desc',
      page: 2,
      pageSize: 50,
    })
    await nextTick()

    // When 模拟浏览器刷新，重新创建 Pinia 与工作区 store。
    setActivePinia(createPinia())
    const restored = useWorkspaceStore()

    // Then 标签顺序、激活页面和列表查询状态恢复，但 dirty 不恢复，避免虚假的未保存提示。
    expect(restored.tabs.map(tab => tab.path)).toEqual([
      '/workspace',
      '/developer/lists/PurchaseOrder',
      '/developer/documents/PurchaseOrder/PO-1',
    ])
    expect(restored.activePath).toBe('/developer/documents/PurchaseOrder/PO-1')
    expect(restored.tabs.find(tab => tab.path.endsWith('/PO-1'))?.dirty).toBeUndefined()
    expect(restored.getListState('PurchaseOrder')).toMatchObject({ page: 2, pageSize: 50, sortDirection: 'desc' })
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
