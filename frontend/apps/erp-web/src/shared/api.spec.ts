import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, createJsonRequesterWithAuthRedirect, formatApiError, requestJson, requestJsonWithAuthRedirect } from './api'
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
describe('shared API error handling', () => {
  it('parses the standard API error envelope and keeps trace IDs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'DATABASE_UNAVAILABLE', message: '数据库暂不可用', traceId: 'trace-123', retryable: true,
    }), { status: 503, headers: { 'content-type': 'application/json' } })))
    await expect(requestJson('/api/test')).rejects.toMatchObject({
      status: 503, detail: { code: 'DATABASE_UNAVAILABLE', traceId: 'trace-123', retryable: true },
      message: 'ZTX 服务暂时不可用，请稍后重试；如果问题持续，请联系管理员。',
    })
  })
  it('turns connection failures into actionable errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(requestJson('/api/test')).rejects.toMatchObject({
      status: 0, detail: { code: 'NETWORK_UNAVAILABLE', retryable: true },
    })
  })
  it('handles a proxy 503 with a plain-text body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Service Unavailable', { status: 503 })))
    await expect(requestJson('/api/test')).rejects.toBeInstanceOf(ApiRequestError)
    await expect(requestJson('/api/test')).rejects.toMatchObject({ detail: { code: 'HTTP_ERROR', retryable: true } })
  })
  it('does not expose raw server exception messages when userMessage is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'INTERNAL_ERROR', message: '服务暂时无法处理请求，请稍后重试', traceId: 'safe-trace',
    }), { status: 500, headers: { 'content-type': 'application/json' } })))
    try {
      await requestJson('/api/test')
      throw new Error('expected requestJson to reject')
    } catch (cause) {
      expect(formatApiError(cause, false)).toBe('ZTX 服务处理请求时发生错误，请稍后重试。')
      expect(formatApiError(cause)).toContain('safe-trace')
      expect(formatApiError(cause)).not.toContain('secret')
    }
  })
  it('保留服务端字段校验错误以便定位表单控件', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'INVALID_QUANTITY',
      message: '采购数量必须大于零',
      fieldErrors: [{ field: 'items[0].quantity', code: 'INVALID_QUANTITY', message: '采购数量必须大于零' }],
      traceId: 'field-trace',
    }), { status: 400, headers: { 'content-type': 'application/json' } })))
    await expect(requestJson('/api/test')).rejects.toMatchObject({
      detail: { fieldErrors: [{ field: 'items[0].quantity', code: 'INVALID_QUANTITY' }] },
    })
  })
  it('formats the user message and trace reference for inline errors', () => {
    const error = new ApiRequestError(500, {
      code: 'INTERNAL', message: 'detail', userMessage: '操作失败', traceId: 'abc', retryable: true,
    })
    expect(formatApiError(error)).toBe('操作失败（错误编号：abc）')
    expect(formatApiError(error, false)).toBe('操作失败')
  })
  it('supports empty 204 responses and merges Headers instances', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestJson('/api/test', {
      method: 'DELETE',
      headers: new Headers({ 'X-Test-Header': 'present' }),
    })).resolves.toBeUndefined()
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit
    const headers = new Headers(requestOptions.headers)
    expect(headers.get('accept')).toBe('application/json')
    expect(headers.get('x-test-header')).toBe('present')
    expect(requestOptions.credentials).toBe('include')
  })
  it('redirects to the caller-selected login route when the session expires', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'SESSION_EXPIRED', message: '登录状态已失效', traceId: 'session-trace',
    }), { status: 401, headers: { 'content-type': 'application/json' } })))
    const redirect = vi.fn()
    await expect(requestJsonWithAuthRedirect('/api/test', undefined, redirect)).rejects.toMatchObject({ status: 401 })
    expect(redirect).toHaveBeenCalledTimes(1)
  })
  it('does not redirect for non-authentication API errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'FORBIDDEN', message: '无权访问', traceId: 'forbidden-trace',
    }), { status: 403, headers: { 'content-type': 'application/json' } })))
    const redirect = vi.fn()
    await expect(requestJsonWithAuthRedirect('/api/test', undefined, redirect)).rejects.toMatchObject({ status: 403 })
    expect(redirect).not.toHaveBeenCalled()
  })
  it('复用 JSON 请求方法、请求头和请求体，同时保留调用方登录入口', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ saved: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const redirect = vi.fn()
    const request = createJsonRequesterWithAuthRedirect(redirect)

    await expect(request<{ saved: boolean }>('/api/test', 'POST', { name: 'ACME' }))
      .resolves.toEqual({ saved: true })

    const [input, options] = fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit]
    expect(input).toBe('/api/test')
    expect(options.method).toBe('POST')
    expect(new Headers(options.headers).get('content-type')).toBe('application/json')
    expect(options.body).toBe(JSON.stringify({ name: 'ACME' }))
    expect(redirect).not.toHaveBeenCalled()
  })

})