import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlatformAdmin from './PlatformAdmin.vue'
import { requestJsonWithAuthRedirect } from '../../shared/api'

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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

describe('PlatformAdmin', () => {
  it('读取管理员身份期间显示加载状态，成功后显示身份信息', async () => {
    let resolveRequest!: (value: unknown) => void
    const pending = new Promise<unknown>(resolve => { resolveRequest = resolve })
    vi.mocked(requestJsonWithAuthRedirect).mockImplementation(() => pending as never)

    const wrapper = mount(PlatformAdmin)
    await flushPromises()

    expect(wrapper.get('[data-empty-state]').text()).toContain('正在读取平台管理员信息')
    expect(wrapper.text()).not.toContain('管理员账号')

    resolveRequest({ id: 'admin-1', username: 'platform-admin', mfaEnabled: false })
    await flushPromises()

    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
    expect(wrapper.text()).toContain('platform-admin')
    expect(wrapper.text()).toContain('管理员身份')
    wrapper.unmount()
  })

  // 场景：平台管理员可从平台概览进入通用字典管理。
  it('平台概览提供通用字典管理入口', async () => {
    // Given 平台管理员会话有效。
    vi.mocked(requestJsonWithAuthRedirect).mockResolvedValue({
      id: 'admin-1', username: 'platform-admin', mfaEnabled: false,
    } as never)

    // When 加载平台概览。
    const wrapper = mount(PlatformAdmin)
    await flushPromises()

    // Then 显示字典管理入口。
    expect(wrapper.text()).toContain('字典管理')
    expect(wrapper.find('button').exists()).toBe(true)
    wrapper.unmount()
  })

  it('读取失败时显示错误空状态，并可重试恢复', async () => {
    vi.mocked(requestJsonWithAuthRedirect)
      .mockRejectedValueOnce(new Error('平台身份服务暂不可用'))
      .mockResolvedValueOnce({ id: 'admin-1', username: 'platform-admin', mfaEnabled: true } as never)

    const wrapper = mount(PlatformAdmin)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('平台身份服务暂不可用')
    expect(wrapper.get('[data-empty-state]').text()).toContain('平台管理员信息暂不可用')

    await wrapper.get('[data-empty-state] button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-empty-state]').exists()).toBe(false)
    expect(wrapper.text()).toContain('platform-admin')
    expect(requestJsonWithAuthRedirect).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
