import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

export interface WorkspaceTab { path: string; title: string; closable: boolean; dirty?: boolean }

/** 列表查询状态按 DocType 保存在工作区，切换到单据表单后返回时恢复。 */
export interface WorkspaceListState {
  quickFilterValues: Record<string, string>
  quickLinkLabels: Record<string, string>
  filters: unknown
  appliedFilters: unknown
  sortField: string
  sortDirection: 'asc' | 'desc'
  page: number
  /** 旧版本的 sessionStorage 记录可能没有 pageSize，读取时回退为默认值。 */
  pageSize?: number
}
type WorkspaceMode = 'tenant' | 'platform'

export const useWorkspaceStore = defineStore('workspace', () => {
  const mode = ref<WorkspaceMode>('tenant')
  const tenantTabs = ref<WorkspaceTab[]>([{ path: '/workspace', title: '工作台', closable: false }])
  const platformTabs = ref<WorkspaceTab[]>([{ path: '/platform/admin', title: '平台概览', closable: false }])
  const tenantActivePath = ref('/workspace')
  const platformActivePath = ref('/platform/admin')
  const listStates = ref<Record<string, WorkspaceListState>>({})
  // 用户明确放弃并关闭标签后，记下该路径；该表单下次激活时重新读取服务端值。
  const discardedTabPaths = ref<Record<string, boolean>>({})
  const tabs = computed(() => mode.value === 'platform' ? platformTabs.value : tenantTabs.value)
  const activePath = computed(() => mode.value === 'platform' ? platformActivePath.value : tenantActivePath.value)

  function getListState(key: string): WorkspaceListState | undefined {
    return listStates.value[key]
  }

  function setListState(key: string, state: WorkspaceListState) {
    listStates.value[key] = state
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

  return { mode, tabs, activePath, setMode, openTab, activateTab, updateTabTitle, setDirty, markTabDiscarded, consumeTabDiscarded, replaceTabPath, closeTab, getListState, setListState }
})
