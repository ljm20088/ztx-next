import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import FilterBuilder from './FilterBuilder.vue'
import type { FilterGroup } from '../filter-query'
import { DocumentClient } from '../document-client'
import type { ListDataSource } from './list-data-source'

function createDataSource(client = new DocumentClient()): ListDataSource {
  return {
    getMetadata: client.getMetadata.bind(client),
    list: client.list.bind(client),
    searchReferences: client.searchReferences.bind(client),
    getReference: client.getReference.bind(client),
    dictionaries: client,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('FilterBuilder', () => {
  // 场景：筛选构建器应先创建 OR 条件组，再允许组内添加 AND 条件。
  it('创建条件组并在组内添加字段条件', async () => {
    // Given 可筛选的状态字段
    const wrapper = mount(FilterBuilder, {
      props: {
        dataSource: createDataSource(),
        modelValue: { type: 'group', logic: 'or', children: [] },
        fields: [{ name: 'status', label: '状态', type: 'select', options: ['Draft', 'Submitted'] }],
      },
    })
    // When 创建一个条件组，再向组内添加条件
    await wrapper.findAll('button').find(button => button.text().trim() === '高级条件')!.trigger('click')
    const addGroup = wrapper.findAll('button').find(button => button.text().trim() === '+ 添加条件组')
    expect(addGroup).toBeDefined()
    await addGroup!.trigger('click')
    await wrapper.setProps({ modelValue: wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup })
    const nestedGroup = wrapper.find('[aria-label="嵌套筛选条件组"]')
    const addCondition = nestedGroup.findAll('button').find(button => button.text().trim() === '+ 添加条件')
    expect(addCondition).toBeDefined()
    await addCondition!.trigger('click')
    await wrapper.setProps({ modelValue: wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup })
    // Then 字段、操作符和值控件均可见，且根组保持 OR
    expect(wrapper.find('[aria-label="筛选字段"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="筛选操作符"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('且（AND）')
    expect(wrapper.emitted('update:modelValue')).toBeDefined()
  })

  // 场景：根 AND 条件组应允许直接添加单条条件，不强制用户先创建嵌套组。
  it('允许根条件组直接添加单条筛选条件', async () => {
    // Given 一个可筛选的状态字段和空根条件组。
    const wrapper = mount(FilterBuilder, {
      props: {
        dataSource: createDataSource(),
        modelValue: { type: 'group', logic: 'and', children: [] },
        fields: [{ name: 'status', label: '状态', type: 'select', options: ['Draft', 'Submitted'] }],
      },
    })
    // When 用户直接添加一条条件。
    const addCondition = wrapper.findAll('button').find(button => button.text().trim() === '+ 添加条件')
    expect(addCondition).toBeDefined()
    await addCondition!.trigger('click')
    // Then 根组新增状态条件，逻辑仍保持 AND。
    const emitted = wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup
    expect(emitted.logic).toBe('and')
    expect(emitted.children[0]).toMatchObject({ type: 'condition', field: 'status', operator: 'eq', value: '' })
  })

  // 场景：Link 类型条件必须通过关联选择器提交目标记录 ID，而不是提交显示文本。
  it('使用关联选择器选择 Link 筛选值', async () => {
    // Given 一个可筛选的供应商 Link 字段。
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{ id: 'supplier-1', label: '供应商甲' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(FilterBuilder, {
      props: {
        dataSource: createDataSource(new DocumentClient('/api/v1/platform', 'platform')),
        modelValue: {
          type: 'group',
          logic: 'or',
          children: [{
            type: 'group',
            logic: 'and',
            children: [{ type: 'condition', field: 'supplier', operator: 'eq', value: '' }],
          }],
        },
        fields: [{ name: 'supplier', label: '供应商', type: 'link', target: 'Supplier' }],
      },
    })
    // When 搜索并选择供应商。
    await wrapper.get('[aria-label="筛选值"]').setValue('供应商')
    await flushPromises()
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
      .find(element => element.textContent?.includes('供应商甲'))
    expect(option).toBeDefined()
    option?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    option?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    // Then 条件值保存供应商 ID。
    const emitted = wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup
    expect((emitted.children[0] as FilterGroup).children[0]).toMatchObject({ value: 'supplier-1' })
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/platform/references/Supplier?')
  })

  // 场景：重新打开筛选构建器时，已保存的 Link ID 应恢复为关联记录显示名称。
  it('恢复已有 Link 筛选值的显示名称', async () => {
    // Given 一个已有供应商 ID 的 Link 筛选条件。
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: 'supplier-1',
      label: '供应商甲',
    }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(FilterBuilder, {
      props: {
        dataSource: createDataSource(),
        modelValue: {
          type: 'group',
          logic: 'or',
          children: [{
            type: 'group',
            logic: 'and',
            children: [{ type: 'condition', field: 'supplier', operator: 'eq', value: 'supplier-1' }],
          }],
        },
        fields: [{ name: 'supplier', label: '供应商', type: 'link', target: 'Supplier' }],
      },
    })
    // When 构建器恢复关联记录显示名称。
    await flushPromises()
    // Then 输入框显示供应商名称，并通过 ID 查询关联记录。
    expect((wrapper.get('[aria-label="筛选值"]').element as HTMLInputElement).value).toBe('供应商甲')
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('id=supplier-1')
  })

  // 场景：日期筛选保持单行，快捷范围在日历弹层内选择并生成两个普通日期条件。
  it('在日历内选择本周快捷范围并转换为嵌套 gte / lte 条件', async () => {
    const wrapper = mount(FilterBuilder, {
      attachTo: document.body,
      props: {
        dataSource: createDataSource(),
        modelValue: {
          type: 'group',
          logic: 'and',
          children: [{ type: 'condition', field: 'order_date', operator: 'eq', value: '' }],
        },
        fields: [{ name: 'order_date', label: '采购日期', type: 'date' }],
      },
    })
    // Given 日期筛选行使用与普通条件相同的单行布局。
    const row = wrapper.find('.mb-3 > .grid')
    expect(row.exists()).toBe(true)
    // Then 日期条件优先给日期文本与右侧两个操作按钮留出足够空间。
    expect(row.classes()).toContain('grid-cols-[100px_84px_minmax(190px,1fr)_28px]')
    expect(row.find('[aria-label="筛选日期"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="日期快捷范围"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('自定义区间')
    // When 日期输入框获得焦点并选择本周快捷范围。
    await wrapper.get('[aria-label="筛选日期"]').trigger('focus')
    await flushPromises()
    const option = document.querySelector<HTMLButtonElement>('[data-ztx-date-calendar] button[aria-label="快捷范围：本周"]')
    expect(option).not.toBeNull()
    expect(option!.className).toContain('min-h-10')
    option!.click()
    await flushPromises()
    // Then 快捷范围仍生成同一字段的 AND 闭区间，便于用户继续编辑两个普通条件。
    const emitted = wrapper.emitted('update:modelValue')?.at(-1)?.[0] as FilterGroup
    expect(emitted.children[0]).toMatchObject({
      type: 'group',
      logic: 'and',
      children: [
        { type: 'condition', field: 'order_date', operator: 'gte' },
        { type: 'condition', field: 'order_date', operator: 'lte' },
      ],
    })
    wrapper.unmount()
  })

  // 场景：手动日期区间无需专用区间控件，两条普通日期条件即可表达。
  it('使用两条普通日期条件表示手动日期区间', () => {
    const wrapper = mount(FilterBuilder, {
      props: {
        dataSource: createDataSource(),
        modelValue: {
          type: 'group',
          logic: 'and',
          children: [
            { type: 'condition', field: 'order_date', operator: 'gte', value: '2026-12-01' },
            { type: 'condition', field: 'order_date', operator: 'lte', value: '2026-12-16' },
          ],
        },
        fields: [{ name: 'order_date', label: '采购日期', type: 'date' }],
      },
    })
    // Then 两条条件各自是一行，开始和结束日期可独立编辑。
    const inputs = wrapper.findAll('[aria-label="筛选日期"]')
    expect(inputs).toHaveLength(2)
    expect((inputs[0].element as HTMLInputElement).value).toBe('2026-12-01')
    expect((inputs[1].element as HTMLInputElement).value).toBe('2026-12-16')
    expect(wrapper.text()).not.toContain('自定义区间')
    expect(wrapper.find('[aria-label="日期范围"]').exists()).toBe(false)
  })

})
