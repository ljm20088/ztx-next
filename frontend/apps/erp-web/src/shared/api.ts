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
