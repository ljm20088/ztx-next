import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NumberingSettings from './NumberingSettings.vue'
import { requestJsonWithAuthRedirect } from '../../shared/api'

vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: vi.fn() }),
}))

vi.mock('../../shared/api', () => ({
  formatApiError: (cause: unknown) => cause instanceof Error ? cause.message : '请求失败',
  requestJsonWithAuthRedirect: vi.fn(),
}))

afterEach(() => vi.clearAllMocks())

const numberingEntry = {
  doctype: 'purchase_order',
  label: '采购订单',
  numberFields: [{ name: 'code', label: '采购订单号' }],
  rule: null,
}

describe('NumberingSettings', () => {
  it('加载编号规则期间显示加载状态，成功后显示专用配置表单', async () => {
    let resolveRequest!: (value: unknown) => void
    const pending = new Promise<unknown>(resolve => { resolveRequest = resolve })
    vi.mocked(requestJsonWithAuthRedirect).mockImplementation(() => pending as never)

    const wrapper = mount(NumberingSettings)
    await flushPromises()

    expect(wrapper.get('[data-empty-state]').text()).toContain('正在加载编号规则')
    expect(wrapper.find('label').exists()).toBe(false)

    resolveRequest({ items: [numberingEntry] })
    await flushPromises()

    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
    expect(wrapper.text()).toContain('采购订单')
    expect(wrapper.text()).toContain('编号方式')
    expect(wrapper.text()).toContain('保存编号规则')
    wrapper.unmount()
  })

  it('没有可配置编号字段的 DocType 时显示真实空状态', async () => {
    vi.mocked(requestJsonWithAuthRedirect).mockResolvedValue({ items: [] } as never)

    const wrapper = mount(NumberingSettings)
    await flushPromises()

    expect(wrapper.get('[data-empty-state]').text()).toContain('暂无可配置的编号字段')
    expect(wrapper.find('label').exists()).toBe(false)
    wrapper.unmount()
  })

  it('读取失败时显示错误状态，并可重试加载编号规则', async () => {
    vi.mocked(requestJsonWithAuthRedirect)
      .mockRejectedValueOnce(new Error('编号规则服务暂不可用'))
      .mockResolvedValueOnce({ items: [numberingEntry] } as never)

    const wrapper = mount(NumberingSettings)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('编号规则服务暂不可用')
    expect(wrapper.get('[data-empty-state]').text()).toContain('编号规则暂不可用')

    await wrapper.get('[data-empty-state] button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
    expect(wrapper.text()).toContain('采购订单')
    expect(requestJsonWithAuthRedirect).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
