import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import LinkAdvancedSearchDialog from './LinkAdvancedSearchDialog.vue'
import type { DocumentDataSource } from '../document-client'
import type { RuntimeField } from '../metadata'

function createDataSource(overrides: {
  metadata?: Record<string, unknown>
  rows?: Array<Record<string, unknown>>
  list?: ReturnType<typeof vi.fn>
  searchReferences?: ReturnType<typeof vi.fn>
} = {}) {
  const list = overrides.list ?? vi.fn().mockResolvedValue({
    items: overrides.rows ?? [{ id: 'supplier-1', supplier_code: 'SUP-001', supplier_name: '供应商甲' }],
    total: 1,
    page: 1,
    pageSize: 10,
  })
  const metadata = overrides.metadata ?? {
    doctype: 'Supplier',
    label: '供应商',
    displayField: 'supplier_name',
    identifierField: 'supplier_code',
    fields: [
      { name: 'supplier_code', label: '供应商编码', type: 'Text' },
      { name: 'supplier_name', label: '供应商名称', type: 'Text' },
      { name: 'status', label: '状态', type: 'Select', options: ['Active', 'Disabled'] },
    ],
    views: {
      list: {
        columns: ['supplier_code', 'supplier_name'],
        filters: ['status'],
        search: { fields: ['supplier_code', 'supplier_name'] },
        sort: ['supplier_code'],
      },
    },
  }
  const searchReferences = overrides.searchReferences ?? vi.fn().mockResolvedValue({ items: [{ id: 'category-1', label: '五金件' }] })
  const source = {
    getMetadata: vi.fn().mockResolvedValue({ metadata }),
    searchReferences,
    dictionaries: {
      scopeKey: 'tenant',
      list,
    },
  }
  return { source: source as unknown as DocumentDataSource, list, getMetadata: source.getMetadata, searchReferences }
}

const stubs = {
  ZDialog: { props: ['open'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' },
  ZAlert: { template: '<div role="alert"><slot /></div>' },
  ZButton: { template: '<button type="button"><slot /></button>' },
  ZDatePicker: { template: '<input />' },
  ZFormField: { template: '<label><slot /></label>' },
  ZInput: { props: ['modelValue'], template: '<input :value="modelValue" />' },
  ZInputNumber: { template: '<input type="number" />' },
  ZPagination: { template: '<div />' },
  ZSelect: { template: '<select />' },
  ZLinkSelect: {
    inheritAttrs: false,
    props: ['modelValue', 'displayValue', 'options', 'loading'],
    emits: ['update:modelValue', 'search', 'select'],
    template: '<div><input v-bind="$attrs" @input="$emit(\'search\', $event.target.value)" /><button v-for="option in options" :key="option.id" type="button" @click="$emit(\'update:modelValue\', option.id); $emit(\'select\', option)">{{ option.label }}</button></div>',
  },
}

afterEach(() => vi.restoreAllMocks())

describe('LinkAdvancedSearchDialog', () => {
  // 场景：高级搜索使用目标 DocType Metadata 驱动列、筛选、搜索字段和列表 API。
  it('加载目标 Metadata 并按配置查询结果，选择时返回稳定 UUID', async () => {
    // Given 一个 Supplier Metadata 和真实列表数据源替身。
    const { source, list, getMetadata } = createDataSource()
    const wrapper = mount(LinkAdvancedSearchDialog, {
      props: {
        open: true,
        target: 'Supplier',
        field: { name: 'supplier', type: 'link', filters: { status: 'Active' } } as RuntimeField,
        record: {},
        dataSource: source,
        dictionaryScopeKey: 'tenant',
      },
      global: { stubs },
    })
    await flushPromises()

    // Then 列表请求使用 Metadata 声明的搜索字段、排序和静态 Link 条件。
    expect(getMetadata).toHaveBeenCalledWith('Supplier')
    expect(list).toHaveBeenCalledWith('Supplier', expect.objectContaining({
      page: 1,
      pageSize: 10,
    }))
    const query = list.mock.calls.at(-1)?.[1]
    expect(query.searchFields).toEqual(['supplier_code', 'supplier_name'])
    expect(query.sortField).toBe('supplier_code')
    expect(query.filters).toMatchObject({
      type: 'group',
      logic: 'and',
      children: [{ type: 'condition', field: 'status', operator: 'eq', value: 'Active' }],
    })
    expect(wrapper.text()).toContain('SUP-001')
    expect(wrapper.text()).toContain('供应商甲')

    // When 用户选择高级搜索结果。
    await wrapper.find('tbody tr').trigger('click')

    // Then 返回供应商 UUID 和 Metadata displayField 标签，并关闭弹窗。
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({
      id: 'supplier-1',
      label: '供应商甲',
      description: 'SUP-001',
    })
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  // 场景：动态 Link 依赖字段未填写时必须拒绝查询，不能退化为无条件搜索。
  it('缺少动态过滤依赖时拒绝发送列表请求', async () => {
    // Given 一个依赖采购组字段的 Link 条件，但当前来源记录尚无采购组。
    const { source, list } = createDataSource()
    const wrapper = mount(LinkAdvancedSearchDialog, {
      props: {
        open: true,
        target: 'Supplier',
        field: { name: 'supplier', type: 'link', filters: { supplier_group: { field: 'purchase_group' } } } as RuntimeField,
        record: {},
        dataSource: source,
        dictionaryScopeKey: 'tenant',
      },
      global: { stubs },
    })
    await flushPromises()

    // Then 显示明确提示，且没有执行目标列表查询。
    expect(wrapper.get('[role="alert"]').text()).toContain('purchase_group')
    expect(list).not.toHaveBeenCalled()
  })
  // 场景：目标 Metadata 中的 Link 筛选字段通过关联选择器选取 UUID，并以等值条件查询。
  it('使用 Link 选择器筛选目标记录并提交关联 UUID', async () => {
    // Given 目标 DocType 声明一个关联分类筛选字段。
    const metadata = {
      doctype: 'Supplier',
      label: '供应商',
      fields: [
        { name: 'supplier_name', label: '供应商名称', type: 'Text' },
        { name: 'category', label: '分类', type: 'Link', target: 'Item Category' },
      ],
      views: { list: { columns: ['supplier_name'], filters: ['category'], search: ['supplier_name'] } },
    }
    const { source, list, searchReferences } = createDataSource({ metadata })
    const wrapper = mount(LinkAdvancedSearchDialog, {
      props: {
        open: true,
        target: 'Supplier',
        field: { name: 'supplier', type: 'link' } as RuntimeField,
        record: {},
        dataSource: source,
        dictionaryScopeKey: 'tenant',
      },
      global: { stubs },
    })
    await flushPromises()

    // When 搜索并选择一个关联分类。
    await wrapper.get('[aria-label="分类"]').setValue('五金')
    await flushPromises()
    expect(searchReferences).toHaveBeenCalledWith('Item Category', '五金')
    await wrapper.findAll('button').find(button => button.text() === '五金件')!.trigger('click')
    await flushPromises()

    // Then 目标列表按关联分类 UUID 等值过滤，而不是按显示文本 contains 查询。
    const query = list.mock.calls.at(-1)?.[1]
    expect(query.filters).toMatchObject({
      type: 'group',
      logic: 'and',
      children: [{ type: 'condition', field: 'category', operator: 'eq', value: 'category-1' }],
    })
  })

})
