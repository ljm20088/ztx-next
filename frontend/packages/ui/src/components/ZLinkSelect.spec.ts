import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZLinkSelect } from '@ztx/ui'

afterEach(() => { document.body.innerHTML = '' })

describe('ZLinkSelect', () => {
  // 场景：用户输入关键词并选择关联项时，控件应返回稳定 ID 而非显示文本。
  it('搜索并选择关联记录', async () => {
    const wrapper = mount(ZLinkSelect, {
      props: {
        modelValue: '',
        options: [{ id: 'supplier-1', label: '供应商甲', description: 'SUP-001' }],
      },
      attrs: { 'aria-label': '供应商' },
    })
    await wrapper.find('input').setValue('供应商')
    expect(wrapper.emitted('search')?.[0]).toEqual(['供应商'])
    expect(wrapper.get('input').classes()).toContain('focus-visible:outline-none')
    expect(wrapper.get('input').classes()).toContain('transition-[border-color,box-shadow]')
    await wrapper.get('input').trigger('focus')
    const option = document.body.querySelector('[role="option"]')
    expect(option).not.toBeNull()
    option?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    option?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['supplier-1'])
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({ label: '供应商甲' })
  })

  // 场景：键盘导航应能够聚焦并确认关联选项。
  it('支持方向键和回车选择', async () => {
    const wrapper = mount(ZLinkSelect, {
      props: { options: [{ id: 'one', label: '选项一' }, { id: 'two', label: '选项二' }] },
    })
    const input = wrapper.find('input')
    await input.trigger('focus')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['two'])
  })
})
