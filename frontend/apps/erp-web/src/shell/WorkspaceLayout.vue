<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ZBell, ZChevronRight, ZCommand, ZMaximize2, ZUserRound, ZX, ZIconButton } from '@ztx/ui'
import { menuModules, platformMenuModules, findFeature } from './navigation/menu'
import { useWorkspaceStore } from './workspace/workspace'
import { dismissErrorNotice, useErrorFeedback } from '../shared/feedback'
const route=useRoute(),router=useRouter(),workspace=useWorkspaceStore(),errorFeedback=useErrorFeedback()
const isPlatformWorkspace=computed(()=>route.path.startsWith('/platform/')&&route.path!='/platform/login')
const activeModuleId=ref('workspace'),openCategoryId=ref<string|null>('personal'),flyoutOpen=ref(false),isTouch=ref(false)
const account=ref<{id:string;username:string;mfaEnabled?:boolean;kind:'platform'|'tenant'}|null>(null),accountMenuOpen=ref(false)
const navCollapsed=ref(localStorage.getItem('ztx-nav-collapsed')==='true'),collapsedMenuOpen=ref(false)
const navRoot=ref<HTMLElement|null>(null),categoryButtons=new Map<string,HTMLButtonElement>(),moduleButtons=new Map<string,HTMLButtonElement>(),flyoutTop=ref(120),flyoutLeft=ref(270),flyoutWidth=ref(252),collapsedMenuLeft=ref(56)
const collapsedMenuRef=ref<HTMLElement|null>(null),collapsedMenuTop=ref(10)
let closeTimer:ReturnType<typeof setTimeout>|undefined
let accountCloseTimer:ReturnType<typeof setTimeout>|undefined
let openedByHover=false
const activeMenuModules=computed(()=>isPlatformWorkspace.value?platformMenuModules:menuModules)
const activeModule=computed(()=>activeMenuModules.value.find(item=>item.id===activeModuleId.value)??activeMenuModules.value[0]!)
const activeCategory=computed(()=>activeModule.value.categories.find(item=>item.id===openCategoryId.value))
// 路由壳层只提供加载期间的通用占位标题；最终业务名称由 DocType Metadata 同步到工作区标签。
function businessDocLabel(value:unknown){return String(value??'').replaceAll('_',' ')}
watch(navCollapsed,value=>localStorage.setItem('ztx-nav-collapsed',String(value)))
watch(()=>route.fullPath,()=>{
 const path=route.path
 if(path==='/'||path==='/tenant/login'||path==='/platform/login')return
 const platform=path.startsWith('/platform/')
 workspace.setMode(platform?'platform':'tenant')
 const modules=platform?platformMenuModules:menuModules
 activeModuleId.value=modules[0]?.id??''
 openCategoryId.value=modules[0]?.categories[0]?.id??null
 const feature=findFeature(path)
 // Tab 标题由路由壳层同步决定；异步表单请求不再修改工作区标签元数据。
 const doctypeLabel=businessDocLabel(route.params.doctype)
 const title=route.name==='metadata-document'
  ? `${doctypeLabel} · ${route.params.id?String(route.params.id).slice(0,8):'新建'}`
  : route.name==='metadata-list'
    ? doctypeLabel
    : feature?.label??String(route.meta.title??'功能页面')
 workspace.openTab({
  path,
  title,
  closable:route.meta.closable!==false,
 })
 flyoutOpen.value=false
 collapsedMenuOpen.value=false
 accountMenuOpen.value=false

},{immediate:true})
function setCategoryButton(id:string,element:HTMLButtonElement|null){if(element)categoryButtons.set(id,element);else categoryButtons.delete(id)}
function setModuleButton(id:string,element:HTMLButtonElement|null){if(element)moduleButtons.set(id,element);else moduleButtons.delete(id)}
function clearCloseTimer(){if(closeTimer)clearTimeout(closeTimer);closeTimer=undefined}
function scheduleClose(){clearCloseTimer();closeTimer=setTimeout(()=>{flyoutOpen.value=false;collapsedMenuOpen.value=false;openedByHover=false},220)}
function onGlobalMenuPointerMove(event:PointerEvent){
 if(!collapsedMenuOpen.value&&!flyoutOpen.value)return
 const target=event.target
 if(target instanceof Element && target.closest('.module-entry, .collapsed-category-popover, .feature-flyout')){
  clearCloseTimer()
  return
 }
 scheduleClose()
}
onMounted(()=>document.addEventListener('pointermove',onGlobalMenuPointerMove))
onBeforeUnmount(()=>document.removeEventListener('pointermove',onGlobalMenuPointerMove))
function onMenuPointerLeave(event:PointerEvent){
 // Given 导航弹层通过 Teleport 挂载到 body，When 指针从触发区移入任一关联弹层，Then 不应误判为离开导航。
 if(event.pointerType==='touch')return
 const next=event.relatedTarget
 if(next instanceof Element && next.closest('.collapsed-category-popover, .feature-flyout'))return
 scheduleClose()
}
function clearAccountCloseTimer(){if(accountCloseTimer)clearTimeout(accountCloseTimer);accountCloseTimer=undefined}
function scheduleAccountClose(){clearAccountCloseTimer();accountCloseTimer=setTimeout(()=>{accountMenuOpen.value=false},220)}
function toggleAccountMenu(){clearAccountCloseTimer();accountMenuOpen.value=!accountMenuOpen.value}
function onAccountMenuPointerLeave(event:PointerEvent){
 // Given 用户点击头像打开账户菜单，When 鼠标移出头像与菜单区域，Then 延迟关闭菜单；触屏上不因抬起关闭。
 if(event.pointerType!=='touch')scheduleAccountClose()
}
function selectModule(id:string){
 if(navCollapsed.value&&activeModuleId.value===id){collapsedMenuOpen.value=!collapsedMenuOpen.value;return}
 activeModuleId.value=id
 openCategoryId.value=activeMenuModules.value.find(item=>item.id===id)?.categories[0]?.id??null
 flyoutOpen.value=false;openedByHover=false;clearCloseTimer();collapsedMenuOpen.value=navCollapsed.value
}
function onModulePointerEnter(id:string){
 if(!navCollapsed.value||isTouch.value)return
 clearCloseTimer();activeModuleId.value=id
 openCategoryId.value=activeMenuModules.value.find(item=>item.id===id)?.categories[0]?.id??null
 flyoutOpen.value=false;openedByHover=false;collapsedMenuOpen.value=true
 void nextTick(()=>{
  const trigger=moduleButtons.get(id)?.getBoundingClientRect(),root=navRoot.value,menuElement=collapsedMenuRef.value
  if(!trigger||!root||!menuElement)return
  // 导航弹层挂载到 body，使用视口坐标，避免被工作区 overflow 和主内容层裁剪。
  const menuRect=menuElement.getBoundingClientRect()
  const firstItem=menuElement.querySelector<HTMLElement>('.category-entry')
  const firstItemOffset=firstItem?firstItem.getBoundingClientRect().top-menuRect.top:42
  const preferredTop=trigger.top-firstItemOffset
  collapsedMenuTop.value=Math.max(8,Math.min(preferredTop,window.innerHeight-menuRect.height-8))
  collapsedMenuLeft.value=Math.min(root.getBoundingClientRect().right-1,window.innerWidth-menuRect.width-8)
 })
}
function onModuleClick(id:string,event:MouseEvent){
 // Given 桌面端指针悬停已打开二级菜单，When 随后的 click 事件到达，Then 不重复切换菜单状态。
 if(navCollapsed.value&&!isTouch.value&&event.detail>0)return
 selectModule(id)
}
function toggleNavigation(){navCollapsed.value=!navCollapsed.value;collapsedMenuOpen.value=false;flyoutOpen.value=false;openedByHover=false;clearCloseTimer()}
function openCategory(id:string){
 clearCloseTimer();openCategoryId.value=id;flyoutOpen.value=true
 nextTick(()=>{
  const button=categoryButtons.get(id),root=navRoot.value
  if(!button||!root)return
  const row=button.getBoundingClientRect(),rootRect=root.getBoundingClientRect()
  const menuRect=collapsedMenuRef.value?.getBoundingClientRect()
  const preferredLeft=navCollapsed.value?(menuRect?.right??collapsedMenuLeft.value+206)-1:rootRect.right-1
  flyoutLeft.value=Math.max(8,preferredLeft)
  flyoutWidth.value=Math.max(120,Math.min(252,window.innerWidth-flyoutLeft.value-8))
  flyoutTop.value=Math.max(12,Math.min(row.top,window.innerHeight-220))
 })
}
function onCategoryPointerEnter(id:string){if(!isTouch.value){openedByHover=true;openCategory(id)}}
function onCategoryClick(id:string){
 if(openedByHover&&openCategoryId.value===id&&flyoutOpen.value){openedByHover=false;return}
 // 点击只负责确保下级菜单打开，不与悬停争夺展开状态，也不反向关闭菜单。
 if(openCategoryId.value===id&&flyoutOpen.value)return
 openCategory(id)
}
function onCategoryKeydown(event:KeyboardEvent,id:string,index:number){
 const categories=activeModule.value.categories
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){
  event.preventDefault();const nextIndex=event.key==='ArrowDown'?(index+1)%categories.length:(index-1+categories.length)%categories.length
  const next=categories[nextIndex];if(next){openCategory(next.id);nextTick(()=>categoryButtons.get(next.id)?.focus())}
 }else if(event.key==='ArrowRight'||event.key==='Enter'||event.key===' '){
  event.preventDefault();openedByHover=false;openCategory(id);nextTick(()=>document.querySelector<HTMLElement>('.feature-flyout [data-feature-first="true"]')?.focus())
 }else if(event.key==='Escape'){event.preventDefault();flyoutOpen.value=false}
}
function onFlyoutKeydown(event:KeyboardEvent){
 const items=Array.from(document.querySelectorAll<HTMLElement>('.feature-flyout [role="menuitem"]'))
 const current=items.indexOf(document.activeElement as HTMLElement)
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){
  event.preventDefault();const next=event.key==='ArrowDown'?(current+1+items.length)%items.length:(current-1+items.length)%items.length;items[next]?.focus()
 }else if(event.key==='Home'){event.preventDefault();items[0]?.focus()}
 else if(event.key==='End'){event.preventDefault();items.at(-1)?.focus()}
 else if(event.key==='Escape'||event.key==='ArrowLeft'){
  event.preventDefault();flyoutOpen.value=false;const id=openCategoryId.value;if(id)nextTick(()=>categoryButtons.get(id)?.focus())
 }
}
async function navigateTo(path:string){
 flyoutOpen.value=false
 // 路由守卫可能因未保存修改拒绝导航；仅在导航成功后由 route watcher 创建/激活 Tab。
 await router.push(path)
}
async function activateTab(path:string){
 // 不提前改变 activePath，避免用户取消未保存提示后出现“激活标签与当前页面不一致”。
 await router.push(path)
}
async function closeTab(path:string,event:Event){
 event.stopPropagation()
 const wasActive=workspace.activePath===path
 const tab=workspace.tabs.find(item=>item.path===path)
 if(!wasActive&&tab?.dirty&&!window.confirm('该标签页有未保存的修改，确定关闭并放弃吗？'))return
 if(wasActive){
  const remaining=workspace.tabs.filter(tab=>tab.path!==path)
  const fallback=remaining[Math.max(0,workspace.tabs.findIndex(tab=>tab.path===path)-1)]?.path??remaining[0]?.path
  if(fallback){
   const failure=await router.push(fallback)
   if(failure)return
  }
 }
 workspace.closeTab(path)
}
async function copyErrorReference(){
 const traceId=errorFeedback.notice?.traceId
 if(!traceId)return
 try{await navigator.clipboard.writeText(traceId)}catch(cause){console.warn('复制错误编号失败',cause)}
}
function toggleFullscreen(){if(!document.fullscreenElement)void document.documentElement.requestFullscreen?.();else void document.exitFullscreen?.()}
function onGlobalKeydown(event:KeyboardEvent){if(event.key==='Escape'&&flyoutOpen.value){flyoutOpen.value=false;const id=openCategoryId.value;if(id)nextTick(()=>categoryButtons.get(id)?.focus())}}
onMounted(()=>{isTouch.value=window.matchMedia('(pointer: coarse)').matches;window.addEventListener('keydown',onGlobalKeydown)})
onBeforeUnmount(()=>{clearCloseTimer();clearAccountCloseTimer();window.removeEventListener('keydown',onGlobalKeydown)})
</script>
<template>
  <div class="ztx-shell h-screen overflow-hidden bg-ztx-page font-sans text-ztx-text">
    <header class="workspace-header sticky top-0 z-[var(--ztx-layer-sticky)] flex h-11 min-h-11 items-center gap-3 border-b border-ztx-border bg-ztx-surface pr-3.5">
      <div class="brand-lockup flex h-ztx-topbar w-ztx-sidebar basis-ztx-sidebar shrink-0 items-center gap-2 border-r border-ztx-border px-4 max-[720px]:w-ztx-sidebar-mobile max-[720px]:basis-ztx-sidebar-mobile" :class="{ 'is-nav-collapsed': navCollapsed, '!w-ztx-sidebar-collapsed !basis-ztx-sidebar-collapsed justify-center px-0 max-[720px]:!w-ztx-sidebar-collapsed-mobile max-[720px]:!basis-ztx-sidebar-collapsed-mobile': navCollapsed }" :aria-label="isPlatformWorkspace ? 'ZTX 平台管理工作区' : 'ZTX 企业工作区'">
        <div class="brand-mark grid size-[26px] place-items-center rounded-[6px] bg-ztx-primary text-ztx-on-primary">
          <ZCommand :size="18" :stroke-width="2.2" />
        </div>
        <div v-if="!navCollapsed" class="brand-wordmark flex flex-col gap-[3px] leading-none">
          <strong class="text-ztx-nav font-bold tracking-ztx-brand">ZTX ERP</strong>
        </div>
      </div>
      <nav class="workspace-tabs flex h-ztx-topbar min-h-ztx-topbar min-w-0 flex-1 items-stretch overflow-x-auto" aria-label="工作区标签">
        <button
          v-for="tab in workspace.tabs"
          :key="tab.path"
          class="workspace-tab relative inline-flex min-h-11 min-w-[104px] max-w-[180px] flex-none items-center justify-center gap-[9px] whitespace-nowrap px-[11px] text-ztx-body text-ztx-muted hover:bg-ztx-surface-soft hover:text-ztx-text"
          :class="{ 'is-active': workspace.activePath === tab.path, 'border-x border-b-2 border-ztx-border border-b-ztx-primary bg-ztx-page font-semibold text-ztx-primary-strong': workspace.activePath === tab.path }"
          :aria-current="workspace.activePath === tab.path ? 'page' : undefined"
          @click="activateTab(tab.path)"
        >
          <span class="min-w-0 truncate" :title="tab.title">{{ tab.title }}</span>
          <span v-if="tab.dirty" class="inline-block size-1.5 shrink-0 rounded-full bg-ztx-warning" aria-label="未保存修改" />
          <span
            v-if="tab.closable"
            class="tab-close grid size-[18px] place-items-center rounded text-ztx-muted hover:bg-ztx-border hover:text-ztx-text"
            role="button"
            :aria-label="'关闭 ' + tab.title"
            tabindex="0"
            @click="closeTab(tab.path, $event)"
            @keydown.enter.stop="closeTab(tab.path, $event)"
          >
            <ZX :size="12" />
          </span>
        </button>
      </nav>
      <div class="header-actions flex shrink-0 items-center gap-1">
        <ZIconButton label="全屏" @click="toggleFullscreen">
          <ZMaximize2 />
        </ZIconButton>
        <ZIconButton label="通知">
          <ZBell />
        </ZIconButton>
        <div class="account-menu-root relative flex items-center" @pointerenter="clearAccountCloseTimer" @pointerleave="onAccountMenuPointerLeave">
          <ZIconButton
            label="用户账户菜单"
            button-class="grid size-8 place-items-center rounded-[5px] bg-transparent text-ztx-text-secondary hover:bg-ztx-surface-warm hover:text-ztx-primary-strong"
            has-popup="menu"
            :expanded="accountMenuOpen"
            @click="toggleAccountMenu"
          >
            <ZUserRound />
          </ZIconButton>
          <div v-if="accountMenuOpen" class="account-menu-panel absolute right-0 top-[calc(100%+7px)] z-[var(--ztx-layer-popover)] w-56 rounded-ztx-md border border-ztx-border bg-ztx-surface p-[7px] shadow-[var(--ztx-shadow-popover)]" role="menu" aria-label="用户账户菜单">
            <div class="account-menu-identity flex flex-col gap-[3px] border-b border-ztx-border px-2.5 pb-[11px] pt-[9px]">
              <strong class="text-ztx-body text-ztx-text">{{ account?.username ?? '尚未登录' }}</strong>
              <small class="text-ztx-caption text-ztx-muted">{{ account ? (account.kind === 'platform' ? '平台管理员' : '企业用户') : '账户' }}</small>
            </div>
            <div class="px-2.5 py-3 text-ztx-caption text-ztx-muted">当前原型尚未接入身份认证服务</div>
          </div>
        </div>
      </div>
    </header>
    <div class="workspace-body flex h-[calc(100vh-var(--ztx-topbar-height))] min-h-0 overflow-hidden" :class="{ 'is-nav-collapsed': navCollapsed }">
      <aside
        ref="navRoot"
        class="ztx-sidebar relative z-20 flex h-full min-h-0 w-ztx-sidebar shrink-0 flex-col border-r border-ztx-border bg-ztx-surface transition-[width,flex-basis] duration-200 max-[720px]:w-ztx-sidebar-mobile max-[720px]:basis-ztx-sidebar-mobile"
        :class="{ 'is-collapsed': navCollapsed, 'has-collapsed-menu': collapsedMenuOpen, '!w-ztx-sidebar-collapsed !basis-ztx-sidebar-collapsed': navCollapsed, 'max-[720px]:!w-ztx-sidebar-collapsed-mobile max-[720px]:!basis-ztx-sidebar-collapsed-mobile': navCollapsed }"
        aria-label="一级菜单"
        @pointerenter="clearCloseTimer"
        @pointerleave="onMenuPointerLeave"
      >
        <nav class="sidebar-navigation min-h-0 flex-1 overflow-y-auto px-[9px] pb-[14px] pt-[10px]" :class="{ 'px-[7px]': navCollapsed }" aria-label="一级菜单">
          <div v-for="module in activeMenuModules" :key="module.id" class="module-group mb-[3px] flex flex-col" @pointerleave="navCollapsed && onMenuPointerLeave($event)">
            <button
              class="module-entry flex min-h-11 w-full items-center justify-start gap-3 rounded-[7px] px-3 text-ztx-section-title text-ztx-text hover:bg-ztx-surface-soft"
              :aria-label="module.label"
              :title="navCollapsed ? module.label : undefined"
              :class="{ 'is-active': activeModuleId === module.id, 'bg-ztx-surface-warm font-semibold text-ztx-primary-strong': activeModuleId === module.id, '!min-h-[46px] justify-center px-0': navCollapsed }"
              :ref="element => setModuleButton(module.id, element as HTMLButtonElement | null)"
              :aria-expanded="navCollapsed ? activeModuleId === module.id && collapsedMenuOpen : activeModuleId === module.id"
              @pointerenter="onModulePointerEnter(module.id)"
              @click="onModuleClick(module.id, $event)"
            >
              <component :is="module.icon" :size="19" :stroke-width="1.8" />
              <span :class="{ hidden: navCollapsed }">{{ module.label }}</span>
              <ZChevronRight
                v-if="!navCollapsed"
                class="module-chevron text-ztx-muted transition-transform duration-150"
                :class="{ 'is-expanded rotate-90': activeModuleId === module.id }"
                :size="15"
              />
            </button>
            <div
              v-if="activeModuleId === module.id && !navCollapsed"
              class="inline-category-list flex flex-col gap-px pb-1.5 pl-[38px] pt-[3px]"
              :aria-label="module.label + '二级菜单'"
            >
              <button
                v-for="(category, index) in module.categories"
                :key="category.id"
                :ref="element => setCategoryButton(category.id, element as HTMLButtonElement | null)"
                class="category-entry flex min-h-[37px] w-full items-center justify-between gap-2 rounded-md px-[10px] text-ztx-nav text-ztx-text-secondary hover:bg-ztx-surface-soft hover:text-ztx-primary-strong"
                 :class="{ 'is-open bg-ztx-surface-soft font-semibold text-ztx-primary-strong': openCategoryId === category.id && flyoutOpen }"
                :aria-expanded="openCategoryId === category.id && flyoutOpen"
                aria-haspopup="menu"
                @pointerenter="onCategoryPointerEnter(category.id)"
                @click="onCategoryClick(category.id)"
                @keydown="onCategoryKeydown($event, category.id, index)"
              >
                <span>{{ category.label }}</span>
                <ZChevronRight :size="15" />
              </button>
            </div>
          </div>
        </nav>
        <Teleport to="body">
        <div
          v-if="navCollapsed && collapsedMenuOpen"
          ref="collapsedMenuRef"
          class="collapsed-category-popover fixed z-[var(--ztx-layer-navigation)] flex w-ztx-collapsed-menu flex-col gap-0.5 rounded-r-ztx-md border border-ztx-border bg-ztx-surface p-2 shadow-[var(--ztx-shadow-popover)]"
          :style="{ top: collapsedMenuTop + 'px', left: collapsedMenuLeft + 'px' }"
          :aria-label="activeModule.label + '二级菜单'"
          @pointerenter="clearCloseTimer"
          @pointerleave="onMenuPointerLeave"
        >
          <div class="collapsed-menu-heading flex min-h-9 items-center border-b border-ztx-border px-[9px] pb-[7px] text-ztx-text"><strong>{{ activeModule.label }}</strong></div>
          <button
            v-for="(category, index) in activeModule.categories"
            :key="category.id"
            :ref="element => setCategoryButton(category.id, element as HTMLButtonElement | null)"
            class="category-entry flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-[9px] text-ztx-nav text-ztx-text-secondary hover:bg-ztx-surface-soft hover:text-ztx-primary-strong"
            :class="{ 'is-open bg-ztx-surface-soft font-semibold text-ztx-primary-strong': openCategoryId === category.id && flyoutOpen }"
            :aria-expanded="openCategoryId === category.id && flyoutOpen"
            aria-haspopup="menu"
            @pointerenter="onCategoryPointerEnter(category.id)"
            @click="onCategoryClick(category.id)"
            @keydown="onCategoryKeydown($event, category.id, index)"
          >
            <span>{{ category.label }}</span>
            <ZChevronRight :size="15" />
          </button>
        </div>
        </Teleport>
        <div class="rail-footer flex items-center justify-start gap-2.5 border-t border-ztx-border px-3.5 py-3 text-ztx-caption" :class="{ 'justify-center px-1.5 py-2.5': navCollapsed }">
          <span class="environment-dot size-[7px] shrink-0 rounded-full bg-ztx-success-indicator shadow-[0_0_0_3px_rgba(108,148,110,0.12)]" />
          <span class="environment-label" :class="{ hidden: navCollapsed }">演示环境</span>
          <button
            class="nav-collapse-toggle ml-auto grid size-[30px] place-items-center rounded-[5px] border border-ztx-border bg-ztx-surface text-ztx-muted hover:bg-ztx-surface-warm hover:text-ztx-primary-strong"
            type="button"
            :aria-label="navCollapsed ? '展开导航栏' : '折叠导航栏'"
            :aria-expanded="!navCollapsed"
            @click="toggleNavigation"
          >
            <ZChevronRight :size="17" :class="{ 'rotate-180': !navCollapsed }" />
          </button>
        </div>
        <Teleport to="body">
        <Transition name="flyout">
          <div
            v-if="flyoutOpen && activeCategory"
            class="feature-flyout fixed z-[var(--ztx-layer-navigation)] max-h-[calc(100vh-24px)] w-[252px] overflow-auto rounded-ztx-md border border-ztx-border-strong bg-ztx-surface p-2.5 shadow-[var(--ztx-shadow-popover)] transition-[opacity,transform] duration-150"
            :style="{ top: flyoutTop + 'px', left: flyoutLeft + 'px', width: flyoutWidth + 'px' }"
            role="menu"
            :aria-label="activeCategory.label + '功能菜单'"
            @pointerenter="clearCloseTimer"
            @pointerleave="onMenuPointerLeave"
            @keydown="onFlyoutKeydown"
          >
            <button
              v-for="(feature, index) in activeCategory.features"
              :key="feature.id"
              class="feature-entry flex min-h-9 w-full items-center justify-start rounded px-2.5 py-2 text-left text-ztx-nav text-ztx-text hover:bg-ztx-surface-warm hover:text-ztx-primary-strong"
              role="menuitem"
              :data-feature-first="index === 0 ? 'true' : undefined"
              @click="navigateTo(feature.path)"
            >
              <span class="feature-copy flex flex-col gap-1">
                <strong>{{ feature.label }}</strong>
              </span>
            </button>
          </div>
        </Transition>
        </Teleport>
      </aside>
      <main class="workspace-main flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-[26px] pt-4 max-[1050px]:px-[18px] max-[720px]:px-3 max-[720px]:pt-3">
        <RouterView v-slot="{ Component, route: viewRoute }"><KeepAlive><component :is="Component" :key="viewRoute.fullPath" /></KeepAlive></RouterView>
        <footer class="workspace-footer mt-auto flex justify-between gap-3 py-[15px] pb-3 text-ztx-caption text-ztx-muted max-[720px]:flex-col max-[720px]:items-start">
          <span>© 2026 ZTX · 制造业低代码 ERP 平台</span>
          <span class="flex items-center gap-[7px]">{{ isPlatformWorkspace ? '平台工作区' : '企业工作区' }} <i class="size-[5px] rounded-full bg-ztx-success-indicator" /> 安全连接</span>
        </footer>
      </main>
    </div>
  </div>
  <div v-if="errorFeedback.notice" class="fixed bottom-4 right-4 z-[var(--ztx-layer-toast)] w-[min(440px,calc(100vw-2rem))] rounded-ztx-md border border-ztx-danger/30 bg-ztx-surface p-3 shadow-[var(--ztx-shadow-popover)]" role="alert" aria-live="assertive">
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <strong class="text-ztx-body text-ztx-danger">{{ errorFeedback.notice.title }}</strong>
        <p class="mb-2 mt-1 text-ztx-caption text-ztx-text">{{ errorFeedback.notice.message }}</p>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-ztx-caption text-ztx-muted">
          <span v-if="errorFeedback.notice.code">错误码：{{ errorFeedback.notice.code }}</span>
          <span v-if="errorFeedback.notice.status">HTTP {{ errorFeedback.notice.status }}</span>
          <span v-if="errorFeedback.notice.retryable">此操作可稍后重试</span>
        </div>
        <button v-if="errorFeedback.notice.traceId" class="mt-2 break-all text-left text-ztx-caption font-medium text-ztx-primary-strong hover:underline" @click="copyErrorReference">
          复制错误编号：{{ errorFeedback.notice.traceId }}
        </button>
      </div>
      <button class="shrink-0 rounded px-2 text-ztx-muted hover:bg-ztx-surface-soft" aria-label="关闭错误提示" @click="dismissErrorNotice">×</button>
    </div>
  </div>
</template>
