import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDialog from './ZDialog.vue'

describe('ZDialog', () => {
  // 场景：对话框应统一呈现标题、说明、内容、页脚和关闭操作。
  it('呈现可访问的对话框结构与统一尺寸', () => {
    // Given 一个带说明和操作区的中尺寸对话框。
    const wrapper = mount(ZDialog, {
      props: { open: true, title: '确认提交', description: '提交后将进入审批流程。', size: 'md' },
      slots: { default: '采购订单内容', footer: '<button>取消</button>' },
      global: {
        stubs: {
          DialogRoot: { template: '<div><slot /></div>' },
          DialogPortal: { template: '<div><slot /></div>' },
          DialogOverlay: { template: '<div v-bind="$attrs" class="dialog-overlay-stub" />' },
          DialogContent: { template: '<section role="dialog" v-bind="$attrs"><slot /></section>' },
          DialogTitle: { template: '<h2><slot /></h2>' },
          DialogDescription: { template: '<p><slot /></p>' },
          DialogClose: { template: '<div><slot /></div>' },
        },
      },
    })

    // When 对话框完成渲染。
    // Then 标题、说明、内容、页脚、关闭名称和视觉层级均可识别。
    expect(wrapper.get('[role="dialog"]').text()).toContain('确认提交')
    expect(wrapper.text()).toContain('提交后将进入审批流程。')
    expect(wrapper.text()).toContain('采购订单内容')
    expect(wrapper.text()).toContain('取消')
    const closeButton = wrapper.get('button[aria-label="关闭对话框"]')
    expect(closeButton.classes()).toContain('ztx-focus-ring')
    expect(closeButton.classes()).not.toContain('focus-visible:ring-2')
    expect(wrapper.get('[role="dialog"]').attributes('data-ztx-overlay')).toBeDefined()
    expect(wrapper.get('.dialog-overlay-stub').attributes('data-ztx-overlay')).toBeDefined()
    expect(wrapper.get('[role="dialog"]').classes()).toContain('shadow-ztx-dialog')
  })

  // 场景：不可关闭的流程对话框不应显示关闭按钮。
  it('支持隐藏关闭按钮', () => {
    const wrapper = mount(ZDialog, {
      props: { open: true, title: '处理中', closeable: false },
      global: {
        stubs: {
          DialogRoot: { template: '<div><slot /></div>' },
          DialogPortal: { template: '<div><slot /></div>' },
          DialogOverlay: true,
          DialogContent: { template: '<section role="dialog"><slot /></section>' },
          DialogTitle: { template: '<h2><slot /></h2>' },
          DialogDescription: true,
          DialogClose: { template: '<div><slot /></div>' },
        },
      },
    })
    expect(wrapper.find('button[aria-label="关闭对话框"]').exists()).toBe(false)
  })
})
