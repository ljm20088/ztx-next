import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZToastViewport from './ZToastViewport.vue'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('ZToastViewport', () => {
  // 场景：通知视口应脱离局部裁切容器，并位于全局反馈层级。
  it('Teleport 到 body 并使用全局 Toast 层级', () => {
    // Given 一个包含通知内容的视口。
    mount(ZToastViewport, { slots: { default: '<div class="toast-item">已保存</div>' } })

    // When 通知视口挂载。
    const viewport = document.body.querySelector('[role="region"][aria-label="通知区域"]')

    // Then 视口位于 body，具备全局层级且内容可交互。
    expect(viewport).not.toBeNull()
    expect(viewport?.classList.contains('z-[var(--ztx-layer-toast)]')).toBe(true)
    expect(viewport?.querySelector('.toast-item')?.textContent).toBe('已保存')
  })
})
