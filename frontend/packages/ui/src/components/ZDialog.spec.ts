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
          DialogTitle: { template: '<h2 v-bind="$attrs"><slot /></h2>' },
          DialogDescription: { template: '<p v-bind="$attrs"><slot /></p>' },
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
    expect(wrapper.get('.ztx-dialog-body').exists()).toBe(true)
    expect(wrapper.get('header').classes()).toContain('border-b')
    expect(wrapper.get('footer').classes()).toContain('border-t')
    expect(wrapper.get('h2').classes()).toContain('text-ztx-section-title')
    expect(wrapper.get('p').classes()).toContain('text-ztx-body')
  })

  // 场景：只有页脚操作的确认框不应渲染空白正文区。
  it('在无正文内容时隐藏空白内容区并保留清晰的操作分隔', () => {
    const wrapper = mount(ZDialog, {
      props: { open: true, title: '放弃未保存的修改？', description: '关闭后，该标签页尚未保存的修改将被丢弃。', size: 'sm' },
      slots: { footer: '<button>继续编辑</button><button>放弃修改</button>' },
      global: {
        stubs: {
          DialogRoot: { template: '<div><slot /></div>' },
          DialogPortal: { template: '<div><slot /></div>' },
          DialogOverlay: { template: '<div />' },
          DialogContent: { template: '<section role="dialog" v-bind="$attrs"><slot /></section>' },
          DialogTitle: { template: '<h2 v-bind="$attrs"><slot /></h2>' },
          DialogDescription: { template: '<p v-bind="$attrs"><slot /></p>' },
          DialogClose: { template: '<div><slot /></div>' },
        },
      },
    })

    expect(wrapper.find('.ztx-dialog-body').exists()).toBe(false)
    expect(wrapper.get('header').classes()).not.toContain('border-b')
    expect(wrapper.get('footer').classes()).toContain('border-t')
    expect(wrapper.get('footer').text()).toContain('放弃修改')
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
          DialogTitle: { template: '<h2 v-bind="$attrs"><slot /></h2>' },
          DialogDescription: true,
          DialogClose: { template: '<div><slot /></div>' },
        },
      },
    })
    expect(wrapper.find('button[aria-label="关闭对话框"]').exists()).toBe(false)
  })
})
