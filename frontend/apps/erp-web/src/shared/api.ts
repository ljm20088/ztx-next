import { ApiClientError, requestJson } from '@ztx/api-client'

export {
  ApiClientError as ApiRequestError,
  formatApiError,
  requestJson,
} from '@ztx/api-client'

/** Share session-expiry handling without coupling the API client to Vue Router. */
export async function requestJsonWithAuthRedirect<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  onUnauthorized: () => Promise<unknown> | void,
): Promise<T> {
  try {
    return await requestJson<T>(input, init)
  } catch (cause) {
    if (cause instanceof ApiClientError && cause.status === 401) await onUnauthorized()
    throw cause
  }
}

/** Reuse the same JSON request shape while leaving the login destination to each page. */
export function createJsonRequesterWithAuthRedirect(
  onUnauthorized: () => Promise<unknown> | void,
) {
  return function request<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
    return requestJsonWithAuthRedirect<T>(path, {
      method,
      headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    }, onUnauthorized)
  }
}
