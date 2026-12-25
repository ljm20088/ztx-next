import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TenantOrganization from './TenantOrganization.vue'
import { requestJsonWithAuthRedirect } from '../../shared/api'

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { feature: 'companies' } }),
  useRouter: () => ({ replace: vi.fn() }),
}))

vi.mock('../../shared/api', () => {
  const requestJsonWithAuthRedirect = vi.fn()
  return {
    formatApiError: (cause: unknown) => cause instanceof Error ? cause.message : '请求失败',
    requestJsonWithAuthRedirect,
    createJsonRequesterWithAuthRedirect: (
      onUnauthorized: () => Promise<unknown> | void,
    ) => (
      path: string,
      method: string = 'GET',
      payload?: unknown,
    ) => requestJsonWithAuthRedirect(path, {
      method,
      headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    }, onUnauthorized),
  }
})

afterEach(() => vi.clearAllMocks())

describe('TenantOrganization', () => {
  it('加载期间显示加载状态，返回数据后显示通用表格', async () => {
    let resolveRequest!: (value: unknown) => void
    const pending = new Promise<unknown>(resolve => { resolveRequest = resolve })
    vi.mocked(requestJsonWithAuthRedirect).mockImplementation(() => pending as never)

    const wrapper = mount(TenantOrganization)
    await flushPromises()
    expect(wrapper.get('[data-empty-state]').text()).toContain('正在加载企业信息')

    resolveRequest({ items: [{ id: 'company-1', code: 'ACME', name: '示例企业' }] })
    await flushPromises()

    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
    expect(wrapper.get('table').text()).toContain('ACME')
    expect(wrapper.get('table').text()).toContain('示例企业')
    wrapper.unmount()
  })

  it('没有记录时显示明确的空状态', async () => {
    vi.mocked(requestJsonWithAuthRedirect).mockResolvedValue({ items: [] } as never)

    const wrapper = mount(TenantOrganization)
    await flushPromises()

    expect(wrapper.get('[data-empty-state]').text()).toContain('暂无企业信息')
    expect(wrapper.find('tbody tr').exists()).toBe(true)
    wrapper.unmount()
  })

  it('搜索无匹配时显示搜索空状态而不是普通空列表', async () => {
    vi.mocked(requestJsonWithAuthRedirect).mockResolvedValue({
      items: [{ id: 'company-1', code: 'ACME', name: '示例企业' }],
    } as never)

    const wrapper = mount(TenantOrganization)
    await flushPromises()
    await wrapper.get('input[placeholder="搜索当前列表"]').setValue('不存在的企业')

    expect(wrapper.get('[data-empty-state]').text()).toContain('未找到匹配记录')
    wrapper.unmount()
  })

  it('首次读取失败时同时保留错误说明和错误空状态', async () => {
    vi.mocked(requestJsonWithAuthRedirect).mockRejectedValue(new Error('接口暂不可用'))

    const wrapper = mount(TenantOrganization)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('接口暂不可用')
    expect(wrapper.get('[data-empty-state]').text()).toContain('企业信息暂不可用')
    wrapper.unmount()
  })
})
