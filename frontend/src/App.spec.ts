import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.vue'

describe('ZTX 工作区壳层', () => {
  afterEach(() => vi.unstubAllGlobals())

  // 场景：工作区启动后加载元数据，并支持标签与三级导航交互
  it('加载元数据后应展示 Runtime 状态并可通过三级导航打开功能标签', async () => {
    // Given：元数据接口返回有效定义。
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        valid: true,
        metadata: { doctype: 'Purchase Order' },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    // When：挂载工作区并等待元数据请求完成。
    const wrapper = mount(App)
    await flushPromises()

    // Then：工作区请求正确的元数据接口，并根据响应更新 Runtime 状态。
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/metadata/purchase_order')
    expect(wrapper.get('[aria-label="工作区标签"]').text()).toContain('采购订单')
    expect(wrapper.get('.metadata-status').text()).toContain('采购订单元数据已加载')
    expect(wrapper.text()).toContain('已加载并验证')

    // When：用户悬停采购管理模块，并选择日常作业中的采购收货。
    const purchaseModule = wrapper.findAll('button.module-button').find(button => button.text().includes('采购管理'))
    expect(purchaseModule).toBeDefined()
    await purchaseModule!.trigger('mouseenter')
    await flushPromises()

    // Then：二级菜单和三级菜单按层级展示。
    expect(wrapper.get('[aria-label="二级菜单"]').text()).toContain('日常作业')
    expect(wrapper.get('[aria-label="三级菜单"]').text()).toContain('采购订单')
    const receiptFeature = wrapper.findAll('button.feature-button').find(button => button.text().includes('采购收货'))
    expect(receiptFeature).toBeDefined()

    // When：用户打开采购收货功能。
    await receiptFeature!.trigger('click')

    // Then：工作区新增对应标签，并保持 Runtime 成功状态。
    expect(wrapper.get('[aria-label="工作区标签"]').text()).toContain('采购收货')
    expect(wrapper.get('.metadata-status').text()).toContain('采购订单元数据已加载')
  })

  // 场景：元数据服务不可用时工作区显示降级状态
  it('元数据服务不可用时应保留工作区并显示 Runtime 未就绪', async () => {
    // Given：元数据接口请求失败。
    const fetchMock = vi.fn().mockRejectedValue(new Error('服务端暂不可用'))
    vi.stubGlobal('fetch', fetchMock)

    // When：挂载工作区并等待请求失败处理完成。
    const wrapper = mount(App)
    await flushPromises()

    // Then：工作区仍可用，且明确显示 Runtime 未就绪。
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/metadata/purchase_order')
    expect(wrapper.find('[aria-label="工作区标签"]').exists()).toBe(true)
    expect(wrapper.get('.metadata-status').text()).toContain('Server Runtime 尚未就绪')
  })
})
