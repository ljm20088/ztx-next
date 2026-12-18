import { reactive } from 'vue'

export type ConfirmationOptions = {
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
}

export type OverlayConfirmation = Required<ConfirmationOptions> & { id: number }
export type NotificationOptions = {
  title: string
  description?: string
  tone?: 'info' | 'success' | 'warning' | 'danger'
  duration?: number
}
export type OverlayNotification = Required<Pick<NotificationOptions, 'title' | 'tone' | 'duration'>> &
  Pick<NotificationOptions, 'description'> & { id: number }

const state = reactive({
  confirmations: [] as OverlayConfirmation[],
  notifications: [] as OverlayNotification[],
})
const confirmationResolvers = new Map<number, (confirmed: boolean) => void>()
let nextId = 1

// 同一时刻只展示一个确认框；后续请求按顺序排队，避免并发操作覆盖彼此的 Promise。
export function confirmAction(options: ConfirmationOptions): Promise<boolean> {
  const id = nextId++
  return new Promise(resolve => {
    confirmationResolvers.set(id, resolve)
    state.confirmations.push({
      id,
      title: options.title,
      description: options.description,
      confirmLabel: options.confirmLabel ?? '确定',
      cancelLabel: options.cancelLabel ?? '取消',
      tone: options.tone ?? 'primary',
    })
  })
}

export function settleConfirmation(id: number, confirmed: boolean) {
  const index = state.confirmations.findIndex(item => item.id === id)
  if (index < 0) return
  state.confirmations.splice(index, 1)
  confirmationResolvers.get(id)?.(confirmed)
  confirmationResolvers.delete(id)
}

export function notify(options: NotificationOptions): number {
  const id = nextId++
  state.notifications.push({
    id,
    title: options.title,
    description: options.description,
    tone: options.tone ?? 'info',
    duration: options.duration ?? 4500,
  })
  // 避免连续操作导致通知无限堆积，保留最近四条。
  while (state.notifications.length > 4) state.notifications.shift()
  return id
}

export function dismissNotification(id: number) {
  const index = state.notifications.findIndex(item => item.id === id)
  if (index >= 0) state.notifications.splice(index, 1)
}

export function useOverlayState() {
  return state
}
