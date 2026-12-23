import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlatformAudit from './PlatformAudit.vue'
import { requestJsonWithAuthRedirect } from '../../shared/api'

vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: vi.fn() }),
}))

vi.mock('../../shared/api', () => ({
  ApiRequestError: class ApiRequestError extends Error {
    status = 401
  },
  formatApiError: (error: unknown) => String(error),
  requestJsonWithAuthRedirect: vi.fn(),
}))

afterEach(() => vi.clearAllMocks())

describe('PlatformAudit', () => {
  it('加载期间显示统一加载状态，完成后使用统一表格和结果标签', async () => {
    let resolveRequest!: (value: unknown) => void
    const pending = new Promise<unknown>(resolve => { resolveRequest = resolve })
    vi.mocked(requestJsonWithAuthRedirect).mockImplementation(() => pending as never)

    const wrapper = mount(PlatformAudit)
    await flushPromises()
    expect(wrapper.get('[data-empty-state]').text()).toContain('正在加载审计记录')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()

    resolveRequest([{
      id: 'audit-1',
      eventType: 'LOGIN',
      outcome: 'SUCCESS',
      adminUsername: 'admin',
      tenantCode: 'acme',
      tenantName: '示例企业',
      sourceIp: '127.0.0.1',
      occurredAt: '2026-12-23T00:00:00Z',
    }])
    await flushPromises()

    expect(wrapper.get('table').classes()).toContain('ztx-table')
    expect(wrapper.text()).toContain('登录')
    expect(wrapper.text()).toContain('成功')
    expect(wrapper.text()).toContain('示例企业（acme）')
    expect(wrapper.text()).toContain('127.0.0.1')
    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
  })

  it('空结果使用统一空状态而不是显示空表格', async () => {
    vi.mocked(requestJsonWithAuthRedirect).mockResolvedValue([] as never)
    const wrapper = mount(PlatformAudit)
    await flushPromises()

    expect(wrapper.get('[data-empty-state]').text()).toContain('暂无审计记录')
    expect(wrapper.get('table').classes()).toContain('ztx-table')
  })
})
