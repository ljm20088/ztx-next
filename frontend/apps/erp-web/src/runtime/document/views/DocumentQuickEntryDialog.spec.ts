import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DocumentQuickEntryDialog from './DocumentQuickEntryDialog.vue'
import type { DocumentDataSource } from '../document-client'

function createDataSource(overrides: { canCreate?: boolean; create?: ReturnType<typeof vi.fn> } = {}) {
  const create = overrides.create ?? vi.fn().mockResolvedValue({
    id: 'supplier-uuid',
    supplier_code: 'SUP-NEW',
    supplier_name: '新供应商',
  })
  const metadata = {
    doctype: 'Supplier',
    label: '供应商',
    displayField: 'supplier_name',
    identifierField: 'supplier_code',
    canCreate: overrides.canCreate ?? true,
    quickEntry: { fields: ['supplier_code', 'supplier_name', 'payment_terms', 'hidden_field'] },
    fields: [
      { name: 'supplier_code', label: '供应商编码', type: 'Text', required: true },
      { name: 'supplier_name', label: '供应商名称', type: 'Text', required: true },
      { name: 'payment_terms', label: '付款条件', type: 'Text', createReadOnly: true },
      { name: 'hidden_field', label: '未授权字段', type: 'Text', createReadOnly: true },
      { name: 'description', label: '描述', type: 'Text' },
    ],
  }
  const source = {
    getMetadata: vi.fn().mockResolvedValue({ metadata }),
    create,
    dictionaries: { scopeKey: 'tenant', list: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }) },
  }
  return { source: source as unknown as DocumentDataSource, create, getMetadata: source.getMetadata }
}

const stubs = {
  ZDialog: { props: ['open', 'title'], template: '<div v-if="open" role="dialog" :aria-label="title"><slot /><slot name="footer" /></div>' },
  ZAlert: { template: '<div role="alert"><slot /></div>' },
  ZButton: { props: ['disabled'], template: '<button type="button" :disabled="disabled"><slot /></button>' },
  ZFormField: {
    props: ['label', 'fieldId', 'required', 'error'],
    template: '<label><span>{{ label }}</span><slot /><span v-if="error" role="alert">{{ error }}</span></label>',
  },
  ZInput: {
    props: ['id', 'modelValue', 'disabled', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<input :id="id" :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  ZDatePicker: { template: '<input />' },
  ZInputNumber: { template: '<input type="number" />' },
  ZSelect: { template: '<select />' },
}

afterEach(() => vi.restoreAllMocks())

describe('DocumentQuickEntryDialog', () => {
  // 场景：快速创建只展示 Metadata 白名单中且当前用户可写的字段。
  it('只显示允许快速填写的字段并在创建成功后返回 UUID', async () => {
    // Given 供应商 Metadata 声明快速创建白名单和字段级创建权限。
    const { source, create, getMetadata } = createDataSource()
    const wrapper = mount(DocumentQuickEntryDialog, {
      props: { open: true, target: 'Supplier', dataSource: source, dictionaryScopeKey: 'tenant' },
      global: { stubs },
    })
    await flushPromises()

    // Then 仅展示白名单中可写的字段，不展示只读字段和未列入白名单的字段。
    expect(getMetadata).toHaveBeenCalledWith('Supplier')
    expect(wrapper.find('input#quick-entry-supplier_code').exists()).toBe(true)
    expect(wrapper.find('input#quick-entry-supplier_name').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('付款条件')
    expect(wrapper.text()).not.toContain('未授权字段')
    expect(wrapper.text()).not.toContain('描述')

    // When 用户填写必填字段并创建档案。
    await wrapper.get('#quick-entry-supplier_code').setValue('SUP-NEW')
    await wrapper.get('#quick-entry-supplier_name').setValue('新供应商')
    await wrapper.findAll('button')[1]!.trigger('click')
    await flushPromises()

    // Then 调用通用创建 API 并返回新档案 UUID、名称和业务编号。
    expect(create).toHaveBeenCalledWith('Supplier', {
      supplier_code: 'SUP-NEW',
      supplier_name: '新供应商',
    })
    expect(wrapper.emitted('select')?.[0]?.[0]).toEqual({
      id: 'supplier-uuid',
      label: '新供应商',
      description: 'SUP-NEW',
    })
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  // 场景：快速创建提交前必须校验 Metadata 声明的必填字段。
  it('缺少必填字段时阻止创建并显示字段错误', async () => {
    // Given 必填字段尚未填写的快速创建弹窗。
    const { source, create } = createDataSource()
    const wrapper = mount(DocumentQuickEntryDialog, {
      props: { open: true, target: 'Supplier', dataSource: source, dictionaryScopeKey: 'tenant' },
      global: { stubs },
    })
    await flushPromises()

    // When 用户直接点击创建。
    await wrapper.findAll('button')[1]!.trigger('click')

    // Then 不调用创建 API，并显示对应字段的必填提示。
    expect(create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('此字段为必填项')
  })

  // 场景：没有目标 DocType 创建权限时不允许快速创建。
  it('无创建权限时禁用提交并不调用创建 API', async () => {
    // Given 服务端 Metadata 表明当前用户无创建权限。
    const { source, create } = createDataSource({ canCreate: false })
    const wrapper = mount(DocumentQuickEntryDialog, {
      props: { open: true, target: 'Supplier', dataSource: source, dictionaryScopeKey: 'tenant' },
      global: { stubs },
    })
    await flushPromises()

    // Then 明确提示权限不足且创建按钮不可用。
    expect(wrapper.text()).toContain('当前用户没有创建此类档案的权限')
    expect(wrapper.get('button:last-child').attributes('disabled')).toBeDefined()
    expect(create).not.toHaveBeenCalled()
  })

  // 场景：唯一性或其他服务端校验失败时保留弹窗和用户已输入内容。
  it('服务端创建校验失败时保留输入并显示错误', async () => {
    // Given 创建 API 因业务编码重复而拒绝请求。
    const create = vi.fn().mockRejectedValue(new Error('供应商编码已存在'))
    const { source } = createDataSource({ create })
    const wrapper = mount(DocumentQuickEntryDialog, {
      props: { open: true, target: 'Supplier', dataSource: source, dictionaryScopeKey: 'tenant' },
      global: { stubs },
    })
    await flushPromises()
    await wrapper.get('#quick-entry-supplier_code').setValue('SUP-001')
    await wrapper.get('#quick-entry-supplier_name').setValue('重复供应商')

    // When 用户提交快速创建。
    await wrapper.findAll('button')[1]!.trigger('click')
    await flushPromises()

    // Then 保留弹窗和输入值，展示服务端唯一性校验错误。
    expect(wrapper.text()).toContain('供应商编码已存在')
    expect(wrapper.get('#quick-entry-supplier_code').element).toHaveProperty('value', 'SUP-001')
    expect(wrapper.get('#quick-entry-supplier_name').element).toHaveProperty('value', '重复供应商')
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })
})
