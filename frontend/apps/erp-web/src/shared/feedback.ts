import { reactive } from 'vue'

export type ErrorNotice = {
  id: number
  title: string
  message: string
  code?: string
  traceId?: string
  status?: number
  retryable?: boolean
}

const state = reactive<{ notice: ErrorNotice | null; nextId: number }>({
  notice: null,
  nextId: 1,
})

function newErrorReference() {
  return globalThis.crypto?.randomUUID?.() ?? `client-${Date.now()}-${state.nextId}`
}

export function reportUnexpectedError(cause: unknown, title = '系统发生异常') {
  const id = state.nextId++
  const error = cause instanceof Error ? cause : new Error(String(cause))
  state.notice = {
    id,
    title,
    message: '操作未能正常完成。请重试；如果问题持续，请联系管理员并提供错误编号。',
    code: 'UNEXPECTED_ERROR',
    traceId: newErrorReference(),
  }
  console.error('[ZTX unexpected error]', state.notice.traceId, error)
}


export function dismissErrorNotice() {
  state.notice = null
}

export function useErrorFeedback() {
  return state
}
