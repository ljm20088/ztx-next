import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { DocumentRecord, OneTimeCredential } from '../../runtime/document/document-client'
import type { WorkspaceListState } from '../../runtime/document/views/list-state'
export type { WorkspaceListState } from '../../runtime/document/views/list-state'

export interface WorkspaceTab { path: string; title: string; closable: boolean; dirty?: boolean }

type WorkspaceMode = 'tenant' | 'platform'

export const useWorkspaceStore = defineStore('workspace', () => {
  const storageKey = 'ztx:workspace-session:v1'
  const defaults = {
    tenantTabs: [{ path: '/workspace', title: '工作台', closable: false }],
    platformTabs: [{ path: '/platform/admin', title: '平台概览', closable: false }],
    tenantActivePath: '/workspace',
    platformActivePath: '/platform/admin',
    listStates: {} as Record<string, WorkspaceListState>,
  }
  function readSession() {
    if (typeof window === 'undefined') return defaults
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      if (!raw) return defaults
      const value = JSON.parse(raw) as Partial<typeof defaults>
      const validTabs = (items: unknown, fallback: WorkspaceTab[]) => {
        if (!Array.isArray(items)) return fallback
        const seen = new Set<string>()
        const tabs = items.filter((item): item is WorkspaceTab => {
          if (!item || typeof item !== 'object') return false
          const tab = item as WorkspaceTab
          if (typeof tab.path !== 'string' || typeof tab.title !== 'string' || typeof tab.closable !== 'boolean' || seen.has(tab.path)) return false
          seen.add(tab.path)
          return true
        }).map(item => ({ path: item.path, title: item.title, closable: item.closable }))
        return tabs.length ? tabs : fallback
      }
      return {
        tenantTabs: validTabs(value.tenantTabs, defaults.tenantTabs),
        platformTabs: validTabs(value.platformTabs, defaults.platformTabs),
        tenantActivePath: typeof value.tenantActivePath === 'string' ? value.tenantActivePath : defaults.tenantActivePath,
        platformActivePath: typeof value.platformActivePath === 'string' ? value.platformActivePath : defaults.platformActivePath,
        listStates: value.listStates && typeof value.listStates === 'object' ? value.listStates : defaults.listStates,
      }
    } catch { return defaults }
  }
  const restored = readSession()
  const mode = ref<WorkspaceMode>('tenant')
  const tenantTabs = ref<WorkspaceTab[]>(restored.tenantTabs)
  const platformTabs = ref<WorkspaceTab[]>(restored.platformTabs)
  const tenantActivePath = ref(restored.tenantActivePath)
  const platformActivePath = ref(restored.platformActivePath)
  const listStates = ref<Record<string, WorkspaceListState>>(restored.listStates)
  // 列表选择只在当前应用会话内保留，不写入 sessionStorage，避免持久化业务记录内容。
  const listSelections = ref<Record<string, DocumentRecord[]>>({})
  // 用户明确放弃并关闭标签后，记下该路径；该表单下次激活时重新读取服务端值。
  const discardedTabPaths = ref<Record<string, boolean>>({})
  // 一次性凭据仅在当前应用内存中按目标标签交接，不进入工作区 sessionStorage。
  const oneTimeCredentials = ref<Record<string, OneTimeCredential>>({})
  const tabs = computed(() => mode.value === 'platform' ? platformTabs.value : tenantTabs.value)
  const activePath = computed(() => mode.value === 'platform' ? platformActivePath.value : tenantActivePath.value)

  function getListState(key: string): WorkspaceListState | undefined {
    return listStates.value[key]
  }

  function setListState(key: string, state: WorkspaceListState) {
    listStates.value[key] = state
  }

  function getListSelection(key: string): DocumentRecord[] {
    return [...(listSelections.value[key] ?? [])]
  }

  function setListSelection(key: string, rows: DocumentRecord[]) {
    listSelections.value[key] = [...rows]
  }

  function setMode(next: WorkspaceMode) {
    mode.value = next
  }

  function openTab(tab: WorkspaceTab) {
    const currentTabs = tabs.value
    if (!currentTabs.some(item => item.path === tab.path)) currentTabs.push(tab)
    if (mode.value === 'platform') platformActivePath.value = tab.path
    else tenantActivePath.value = tab.path
  }

  /** 将新建单据保存后的临时表单 Tab 原位迁移到持久化 Document 路径，避免产生重复 Tab。 */
  function replaceTabPath(oldPath: string, newPath: string) {
    const currentTabs = tabs.value
    const index = currentTabs.findIndex(item => item.path === oldPath)
    if (index < 0) return
    const existing = currentTabs.findIndex(item => item.path === newPath)
    if (existing >= 0 && existing !== index) currentTabs.splice(index, 1)
    else currentTabs[index]!.path = newPath
    if (activePath.value === oldPath) {
      if (mode.value === 'platform') platformActivePath.value = newPath
      else tenantActivePath.value = newPath
    }
  }

  function updateTabTitle(path: string, title: string) {
    const tab = tabs.value.find(item => item.path === path)
    if (tab) tab.title = title
  }

  function setDirty(path: string, dirty: boolean) {
    const tab = tabs.value.find(item => item.path === path)
    if (tab) tab.dirty = dirty
  }

  function markTabDiscarded(path: string) {
    discardedTabPaths.value[path] = true
  }

  function consumeTabDiscarded(path: string): boolean {
    if (!discardedTabPaths.value[path]) return false
    delete discardedTabPaths.value[path]
    return true
  }

  function handoffOneTimeCredential(path: string, credential: OneTimeCredential) {
    oneTimeCredentials.value[path] = credential
  }

  function consumeOneTimeCredential(path: string): OneTimeCredential | null {
    const credential = oneTimeCredentials.value[path] ?? null
    if (credential) delete oneTimeCredentials.value[path]
    return credential
  }

  function activateTab(path: string) {
    if (tabs.value.some(item => item.path === path)) {
      if (mode.value === 'platform') platformActivePath.value = path
      else tenantActivePath.value = path
    }
  }

  function closeTab(path: string) {
    const currentTabs = tabs.value
    const index = currentTabs.findIndex(item => item.path === path)
    if (index < 0 || !currentTabs[index]?.closable) return
    const wasActive = activePath.value === path
    currentTabs.splice(index, 1)
    if (wasActive) {
      const fallback = (currentTabs[Math.max(0, index - 1)] ?? currentTabs[0])?.path
      if (mode.value === 'platform') platformActivePath.value = fallback ?? '/platform/admin'
      else tenantActivePath.value = fallback ?? '/workspace'
    }
  }

  if (typeof window !== 'undefined') {
    // 只保存工作区导航与列表查询状态；dirty / 未保存表单内容绝不写入 sessionStorage。
    const persistSession = () => {
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify({
          tenantTabs: tenantTabs.value.map(({ path, title, closable }) => ({ path, title, closable })),
          platformTabs: platformTabs.value.map(({ path, title, closable }) => ({ path, title, closable })),
          tenantActivePath: tenantActivePath.value,
          platformActivePath: platformActivePath.value,
          listStates: listStates.value,
        }))
      } catch { /* 存储不可用或空间不足时不影响工作区使用 */ }
    }
    // 标签和当前页变化时同步写入，避免用户紧接着刷新时丢失尚未执行的异步 watcher。
    watch([tenantTabs, platformTabs, tenantActivePath, platformActivePath, listStates], persistSession, {
      deep: true,
      flush: 'sync',
    })
    // 页面刷新 / 关闭前再保存一次最后状态；未保存表单值与 dirty 标记仍不进入存储。
    window.addEventListener('pagehide', persistSession)
  }

  return { mode, tabs, activePath, setMode, openTab, activateTab, updateTabTitle, setDirty, markTabDiscarded, consumeTabDiscarded, handoffOneTimeCredential, consumeOneTimeCredential, replaceTabPath, closeTab, getListState, setListState, getListSelection, setListSelection }
})
