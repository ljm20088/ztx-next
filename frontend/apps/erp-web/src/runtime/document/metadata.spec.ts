import { describe, expect, it } from 'vitest'
import { inferListColumnWidth, normalizeDoctypeKey, normalizeMetadata, numberInputStep } from './metadata'

describe('normalizeDoctypeKey', () => {
  it('matches route slugs with Metadata DocType display names', () => {
    expect(normalizeDoctypeKey('Purchase Order')).toBe('purchase_order')
    expect(normalizeDoctypeKey('purchase_order')).toBe('purchase_order')
    expect(normalizeDoctypeKey('Work-Order')).toBe('work_order')
    expect(normalizeDoctypeKey('Option Dictionary')).toBe('option_dictionary')
  })
})

describe('normalizeMetadata', () => {
  // 场景：目标 DocType 声明 displayField 时，关联选择器应使用档案名称而不是业务编号。
  it('保留目标档案显示字段', () => {
    // Given Supplier Metadata 将 supplier_name 声明为 displayField。
    const result = normalizeMetadata({
      doctype: 'Supplier',
      displayField: 'supplier_name',
      fields: [
        { name: 'supplier_code', type: 'Text', unique: true },
        { name: 'supplier_name', type: 'Text' },
      ],
    })

    // When Runtime 归一化目标 DocType Metadata。
    // Then 保留显示字段配置，供 Link 高级搜索选择后显示档案名称。
    expect(result.displayField).toBe('supplier_name')
    expect(result.identifierField).toBe('supplier_code')
  })

  it('maps canonical DocType fields, views and child DocType fields to the ERP view model', () => {
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      identifierField: 'purchase_order_no',
      fields: [
        { name: 'purchase_order_no', label: '采购订单号', type: 'Text', unique: true },
        { name: 'supplier', label: '供应商', type: 'Link', required: true, target: 'Supplier', showIdentifier: true, showOptionDescription: false, filters: { status: 'Active', region: { field: 'region' } } },
        { name: 'order_date', label: '采购日期', type: 'Date' },
        { name: 'items', label: '采购明细', type: 'Table', target: 'Purchase Order Item' },
        { name: 'grand_total', label: '合计', type: 'Money', readOnly: true, calculation: { operation: 'sum', table: 'items', field: 'line_total', precision: 2, roundingMode: 'HALF_UP' } },
      ],
      children: [{
        doctype: 'Purchase Order Item',
        parentField: 'items',
        fields: [
          { name: 'quantity', label: '数量', type: 'Quantity', required: true },
          { name: 'unit_price', label: '单价', type: 'Money' },
          { name: 'line_total', label: '行金额', type: 'Money', readOnly: true, calculation: { operation: 'multiply', fields: ['quantity', 'unit_price'], precision: 2, roundingMode: 'HALF_UP' } },
        ],
      }],
      views: {
        list: {
          fields: ['supplier', 'order_date'],
          pinnedColumns: ['supplier'],
          quickFilters: ['supplier', 'order_date'],
        },
        form: { statusField: 'document_state', editableValues: ['Open'], sections: [
          { label: '基本信息', fields: ['supplier', 'order_date'] },
          { label: '采购明细', fields: ['items'] },
        ] },
      },
    })

    expect(result.doctype).toBe('Purchase Order')
    expect(result.list.columns).toEqual(['supplier', 'order_date'])
    expect(result.list.pinnedColumns).toEqual(['supplier'])
    expect(result.list.quickFilters).toEqual(['supplier', 'order_date'])
    expect(result.identifierField).toBe('purchase_order_no')
    expect(result.form.fields).toEqual(['supplier', 'order_date', 'items'])
    expect(result.form.sections.map(section => section.label)).toEqual(['基本信息', '采购明细'])
    expect(result.form.sections[1]).toEqual({ label: '采购明细', fields: ['items'], moreFields: [] })
    expect(result.form.statusField).toBe('document_state')
    expect(result.form.editableValues).toEqual(['Open'])
    expect(result.fields[1]?.target).toBe('Supplier')
    expect(result.fields[1]?.showIdentifier).toBe(true)
    expect(result.fields[1]?.showOptionDescription).toBe(false)
    expect(result.fields[1]?.filters).toEqual({ status: 'Active', region: { field: 'region' } })
    expect(result.fields.map(field => field.type)).toEqual(['input', 'link', 'date', 'table', 'money'])
    expect(result.fields[1]?.required).toBe(true)
    expect(result.fields[1]?.min).toBeUndefined()
    expect(result.fields[3]?.childFields?.map(field => field.type)).toEqual(['quantity', 'money', 'money'])
    expect(result.fields[3]?.childFields?.[2]?.calculation).toEqual({ operation: 'multiply', fields: ['quantity', 'unit_price'], precision: 2, roundingMode: 'HALF_UP' })
    expect(result.fields[4]?.calculation).toEqual({ operation: 'sum', table: 'items', field: 'line_total', precision: 2, roundingMode: 'HALF_UP' })
  })

  it('maps Fetch From declarations on root and child fields', () => {
    // Given 主表与子表字段分别声明同级 Link 的来源字段。
    const result = normalizeMetadata({
      doctype: 'Fetch From Order',
      fields: [
        { name: 'supplier', type: 'Link', target: 'Supplier' },
        { name: 'payment_terms', type: 'Text', fetchFrom: { linkField: 'supplier', sourceField: 'payment_terms' } },
        { name: 'items', type: 'Table', target: 'fetch_from_item' },
      ],
      children: [{
        doctype: 'Fetch From Item',
        parentField: 'items',
        fields: [
          { name: 'supplier', type: 'Link', target: 'Supplier' },
          { name: 'payment_terms', type: 'Text', fetchFrom: { linkField: 'supplier', sourceField: 'payment_terms' } },
        ],
      }],
    })

    // When 读取前端 Runtime 字段模型。
    // Then 主表和子表保留相同的 Link 到来源字段映射。
    expect(result.fields.find(field => field.name === 'payment_terms')?.fetchFrom)
      .toEqual({ linkField: 'supplier', sourceField: 'payment_terms' })
    expect(result.fields.find(field => field.name === 'items')?.childFields?.[1]?.fetchFrom)
      .toEqual({ linkField: 'supplier', sourceField: 'payment_terms' })
  })

  // 场景：Quick Entry 只保留目标 DocType 明确声明的字段，并区分创建权限和字段创建写权限。
  it('解析 Quick Entry 字段白名单与创建权限', () => {
    // Given 目标档案声明快速创建字段，且其中一个字段在创建时只读。
    const result = normalizeMetadata({
      doctype: 'Supplier',
      canCreate: true,
      quickEntry: { fields: ['supplier_code', 'supplier_name', 'payment_terms'] },
      fields: [
        { name: 'supplier_code', type: 'Text', createReadOnly: false },
        { name: 'supplier_name', type: 'Text', required: true, createReadOnly: false },
        { name: 'payment_terms', type: 'Text', createReadOnly: true },
      ],
    })

    // When Runtime 归一化目标档案 Metadata。
    // Then 保留白名单、文档创建权限和字段级创建权限。
    expect(result.canCreate).toBe(true)
    expect(result.quickEntryFields).toEqual(['supplier_code', 'supplier_name', 'payment_terms'])
    expect(result.fields.map(field => field.createReadOnly)).toEqual([false, false, true])
  })

  it('preserves readOnlyAfterCreate as a generic field rule', () => {
    // Given 租户编码只允许在创建时填写，已有记录中不可修改。
    const result = normalizeMetadata({
      doctype: 'Platform Tenant',
      fields: [{ name: 'code', type: 'Text', readOnlyAfterCreate: true }],
    })

    // Then Runtime 保留创建后只读声明，由表单加载已有记录时应用。
    expect(result.fields[0]?.readOnlyAfterCreate).toBe(true)
    expect(result.fields[0]?.readOnly).toBe(false)
  })

  it('treats the field configured as statusField as read-only', () => {
    // Given 状态字段只通过 form.statusField 声明，没有重复配置 readOnly。
    const result = normalizeMetadata({
      doctype: 'Status Test',
      fields: [
        { name: 'subject', type: 'Text' },
        { name: 'status', type: 'Select', dictionary: 'document_status' },
      ],
      views: {
        form: {
          statusField: 'status',
          editableValues: ['Draft'],
        },
      },
    })

    // Then Runtime 自动将状态字段归一化为只读，普通业务字段仍可编辑。
    expect(result.fields.find(field => field.name === 'status')?.readOnly).toBe(true)
    expect(result.fields.find(field => field.name === 'subject')?.readOnly).toBe(false)
    expect(result.form.statusField).toBe('status')
    expect(result.form.editableValues).toEqual(['Draft'])
  })

  it('maps supported quick-filter field types to their runtime controls in Metadata order', () => {
    const result = normalizeMetadata({
      doctype: 'Quick Filter Types',
      fields: [
        { name: 'title', label: '标题', type: 'Text' },
        { name: 'supplier', label: '供应商', type: 'Link', target: 'Supplier' },
        { name: 'status', label: '状态', type: 'Select', dictionary: 'record_status', options: ['Active', 'Disabled'] },
        { name: 'due_date', label: '到期日期', type: 'Date' },
        { name: 'unit_price', label: '单价', type: 'Money' },
        { name: 'quantity', label: '数量', type: 'Quantity' },
        { name: 'ratio', label: '比例', type: 'Decimal' },
      ],
      views: {
        list: {
          fields: ['title', 'supplier', 'status', 'due_date', 'unit_price', 'quantity', 'ratio'],
          quickFilters: ['title', 'supplier', 'status', 'due_date', 'unit_price', 'quantity', 'ratio'],
        },
      },
    })

    expect(result.list.quickFilters).toEqual([
      'title', 'supplier', 'status', 'due_date', 'unit_price', 'quantity', 'ratio',
    ])
    expect(result.fields.map(field => field.type)).toEqual([
      'input', 'link', 'select', 'date', 'money', 'quantity', 'decimal',
    ])
    expect(result.fields[2]?.dictionary).toBe('record_status')
  })
  // 场景：数字字段的最小值和最大值应以十进制字符串保留，避免元数据解析丢失精度。
  it('保留数字字段边界的小数精度', () => {
    // Given 一个金额字段及一个明细数量字段配置精确边界。
    const definition = normalizeMetadata({
      doctype: 'Bounded Numbers',
      fields: [
        { name: 'amount', type: 'Money', min: '-0.10', max: '999999999999.99' },
        { name: 'items', type: 'Table', target: 'Bounded Number Item' },
      ],
      children: [{
        doctype: 'Bounded Number Item',
        parentField: 'items',
        fields: [{ name: 'quantity', type: 'Quantity', min: '0.001', max: '1000000.125' }],
      }],
    })

    // Then 父级与明细边界均以字符串保存，不能转换成 JavaScript 浮点数。
    expect(definition.fields[0]?.min).toBe('-0.10')
    expect(definition.fields[0]?.max).toBe('999999999999.99')
    expect(definition.fields[1]?.childFields?.[0]?.min).toBe('0.001')
    expect(definition.fields[1]?.childFields?.[0]?.max).toBe('1000000.125')
  })

  // 场景：Metadata 应保存字段精度与 spinner 策略，并为金额 / 数量 / 小数生成正确的 step。
  it('按字段精度生成数字步进间隔', () => {
    // Given 不同精度的金额、数量和小数字段。
    const definition = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'amount', type: 'Money' },
        { name: 'quantity', type: 'Quantity' },
        { name: 'weight', type: 'Decimal', precision: 3, showStepper: true },
        { name: 'ratio', type: 'Decimal', precision: 0 },
        { name: 'step_quantity', type: 'Quantity', showStepper: true },
      ],
    })
    // When 计算输入步进并读取 Metadata 配置。
    // Then 金额默认两位、数量默认不限制，显式小数精度按精度计算。
    expect(numberInputStep(definition.fields[0])).toBe('0.01')
    expect(numberInputStep(definition.fields[1])).toBe('any')
    expect(numberInputStep(definition.fields[2])).toBe('0.001')
    expect(numberInputStep(definition.fields[3])).toBe('1')
    expect(numberInputStep(definition.fields[4])).toBe('1')
    expect(definition.fields[2]?.showStepper).toBe(true)
    expect(numberInputStep({ type: 'input' })).toBeUndefined()
    expect(numberInputStep({ type: 'decimal' })).toBe('any')
  })


  it('规范化计算元数据的舍入模式并拒绝不支持的 token', () => {
    const definition = normalizeMetadata({
      doctype: 'Calculation Rounding',
      fields: [{
        name: 'line_amount', type: 'Money', precision: 2, readOnly: true,
        calculation: { operation: 'multiply', fields: ['quantity', 'price'], precision: 2, roundingMode: 'HALF_EVEN' },
      }],
    })
    expect(definition.fields[0]?.calculation?.roundingMode).toBe('HALF_EVEN')
    expect(() => normalizeMetadata({
      doctype: 'Unsupported Rounding',
      fields: [{
        name: 'line_amount', type: 'Money', precision: 2, readOnly: true,
        calculation: { operation: 'multiply', fields: ['quantity', 'price'], precision: 2, roundingMode: 'UNKNOWN' },
      }],
    })).toThrow('不支持的金额舍入规则')
  })

  it('preserves explicit business number fields without injecting a generic code field', () => {
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'purchase_order_no', label: '采购订单号', type: 'Text', required: true, unique: true },
        { name: 'subject', label: '主题', type: 'Text' },
      ],
      views: { list: { fields: ['purchase_order_no', 'subject'] } },
    })

    expect(result.list.columns).toEqual(['purchase_order_no', 'subject'])
    expect(result.identifierField).toBe('purchase_order_no')
    expect(result.fields[0]).toMatchObject({
      name: 'purchase_order_no',
      label: '采购订单号',
      type: 'input',
      required: true,
      unique: true,
    })
    expect(result.fields.some(field => field.name === 'code')).toBe(false)
    expect(result.fields[1]?.name).toBe('subject')
  })

  // 场景：唯一的业务编号字段按字段名约定自动推断，普通字段和 Table 字段不进入默认列表。
  it('推断唯一业务标识字段并默认只显示普通字段', () => {
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'purchase_order_no', label: '采购订单编号', type: 'Text', unique: true },
        { name: 'subject', label: '主题', type: 'Text' },
        { name: 'items', label: '明细', type: 'Table', target: 'purchase_order_item' },
      ],
    })

    expect(result.identifierField).toBe('purchase_order_no')
    expect(result.list.columns).toEqual(['purchase_order_no', 'subject'])
    expect(result.form.sections).toEqual([{ label: '基本信息', fields: ['purchase_order_no', 'subject', 'items'], moreFields: [] }])
  })

  // 场景：多个可能的业务编号不能被擅自选中，只有显式指定后才作为当前记录入口。
  it('业务标识候选不唯一时要求显式指定', () => {
    const fields = [
      { name: 'supplier_code', label: '供应商编码', type: 'Text', unique: true },
      { name: 'legacy_code', label: '旧编码', type: 'Text', unique: true },
    ]
    expect(normalizeMetadata({ doctype: 'Supplier', fields }).identifierField).toBeUndefined()
    expect(normalizeMetadata({ doctype: 'Supplier', fields, identifierField: 'supplier_code' }).identifierField)
      .toBe('supplier_code')
  })

  // 场景：列宽依据表头和当前页内容估算，并始终受字段类型上下限约束。
  it('按内容估算列宽并限制最大宽度', () => {
    expect(inferListColumnWidth({ name: 'order_date', label: '日期', type: 'date' }, ['2026-12-21']))
      .toBe(112)
    expect(inferListColumnWidth({ name: 'supplier', label: '供应商', type: 'link' }, ['东京都非常长的工业设备制造供应商株式会社'.repeat(5)]))
      .toBe(280)
    expect(inferListColumnWidth({ name: 'note', label: '备注', type: 'input' }, ['简短内容']))
      .toBe(120)
  })

  // 场景：表单分区将常用字段与更多字段分开配置，并保持字段顺序且避免重复引用。
  it('保留表单常用字段和更多字段的顺序', () => {
    // Given 一个基本信息分区及一个采购明细分区，更多字段重复引用常用字段和自身。
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'purchase_order_no', type: 'Text' },
        { name: 'supplier', type: 'Link', target: 'Supplier' },
        { name: 'order_date', type: 'Date' },
        { name: 'status', type: 'Select', options: ['Draft'] },
        { name: 'items', type: 'Table', target: 'Purchase Order Item' },
      ],
      views: {
        form: {
          sections: [
            {
              label: '基本信息',
              fields: ['purchase_order_no', 'supplier', 'order_date'],
              moreFields: ['status', 'supplier', 'status'],
            },
            { label: '采购明细', fields: ['items'] },
          ],
        },
      },
    })

    // When Runtime 归一化表单分区。
    // Then 常用字段与更多字段分别保留顺序，重复字段只保留一次。
    expect(result.form.sections[0]).toEqual({
      label: '基本信息',
      fields: ['purchase_order_no', 'supplier', 'order_date'],
      moreFields: ['status'],
    })
    expect(result.form.sections[1]).toEqual({
      label: '采购明细',
      fields: ['items'],
      moreFields: [],
    })
    expect(result.form.fields).toEqual([
      'purchase_order_no', 'supplier', 'order_date', 'status', 'items',
    ])
  })

  // 场景：列表和表单未单独配置时，Runtime 按默认约定生成视图。
  it('推断列表筛选排序搜索字段与默认表单分区', () => {
    const result = normalizeMetadata({
      doctype: 'Simple DocType',
      fields: [
        { name: 'number', label: '编号', type: 'Text' },
        { name: 'description', label: '描述', type: 'Text' },
        { name: 'items', label: '明细', type: 'Table', target: 'simple_item' },
      ],
    })
    expect(result.list.columns).toEqual(['number', 'description'])
    expect(result.list.filters).toEqual(['number', 'description'])
    expect(result.list.sort).toEqual(['number', 'description', 'modified_at'])
    expect(result.list.search).toEqual(['number', 'description'])
    expect(result.form.sections).toEqual([{
      label: '基本信息',
      fields: ['number', 'description', 'items'],
      moreFields: [],
    }])
  })


  // 场景：简单命令表单需要保留 Metadata 中的长度、占位提示和格式约束。
  it('保留文本表单字段的输入约束', () => {
    // Given 一个声明了文本长度、格式和占位提示的租户编码字段。
    const result = normalizeMetadata({
      doctype: 'Platform Tenant',
      fields: [{
        name: 'code',
        label: '租户编码',
        type: 'Text',
        required: true,
        minLength: 2,
        maxLength: 40,
        pattern: '^[a-z][a-z0-9_-]{1,39}$',
        placeholder: '例如：acme',
      }],
      views: {
        form: {
          sections: [{ label: '租户信息', fields: ['code'] }],
        },
      },
    })

    // When Runtime 归一化元数据字段。
    // Then 保留表单输入约束，并按 Metadata 声明的分区和顺序渲染。
    expect(result.fields[0]).toMatchObject({
      name: 'code',
      required: true,
      minLength: 2,
      maxLength: 40,
      pattern: '^[a-z][a-z0-9_-]{1,39}$',
      placeholder: '例如：acme',
    })
    expect(result.form.sections).toEqual([{
      label: '租户信息',
      fields: ['code'],
      moreFields: [],
    }])
  })

})


describe('通用列表操作 Metadata', () => {
  it('解析行操作可见条件与确认信息', () => {
    const result = normalizeMetadata({
      doctype: 'Platform Tenant',
      fields: [{ name: 'status', type: 'Text' }],
      views: {
        list: {
          fields: ['status'],
          actions: [
            {
              name: 'disable',
              label: '停用',
              visibleWhen: { field: 'status', equals: 'ACTIVE' },
              confirmation: {
                title: '停用租户',
                description: '停用后租户无法继续访问。',
                confirmLabel: '停用',
                tone: 'danger',
              },
            },
          ],
        },
      },
    })

    expect(result.list.actions).toEqual([{
      name: 'disable',
      label: '停用',
      visibleWhen: { field: 'status', equals: 'ACTIVE', values: undefined },
      confirmation: {
        title: '停用租户',
        description: '停用后租户无法继续访问。',
        confirmLabel: '停用',
        tone: 'danger',
      },
    }])
  })
})
