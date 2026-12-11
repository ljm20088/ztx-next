import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FilterBuilder from './FilterBuilder.vue'
import type { FilterGroup } from '../filter-query'

describe('FilterBuilder', () => {
  // 场景：筛选构建器应先创建 OR 条件组，再允许组内添加 AND 条件。
  it('创建条件组并在组内添加字段条件', async () => {
    // Given 可筛选的状态字段
    const wrapper = mount(FilterBuilder, {
      props: {
        modelValue: { type: 'group', logic: 'or', children: [] },
        fields: [{ name: 'status', label: '状态', type: 'select', options: ['Draft', 'Submitted'] }],
      },
    })
    // When 创建一个条件组，再向组内添加条件
    await wrapper.get('button').trigger('click')
    await wrapper.setProps({ modelValue: wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup })
    const addCondition = wrapper.findAll('button').find(button => button.text().includes('添加条件'))
    expect(addCondition).toBeDefined()
    await addCondition!.trigger('click')
    await wrapper.setProps({ modelValue: wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup })
    // Then 字段、操作符和值控件均可见，且根组保持 OR
    expect(wrapper.findAll('select').some(select => select.attributes('aria-label') === '筛选字段')).toBe(true)
    expect(wrapper.findAll('select').some(select => select.attributes('aria-label') === '筛选操作符')).toBe(true)
    expect(wrapper.text()).toContain('或（OR）')
    expect(wrapper.emitted('update:modelValue')).toBeDefined()
  })
})
