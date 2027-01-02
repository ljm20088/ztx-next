import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { ZDataGrid, ZPagination } from '@ztx/ui'

describe('ZDataGrid', () => {

  // 场景：空状态插槽应收到当前搜索词，以区分无记录与搜索无匹配。
  it('向空状态插槽提供当前搜索词', async () => {
    // Given 一个有记录且使用自定义空状态的表格。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'Alpha' }],
        columns: [{ accessorKey: 'name', header: '名称' }],
      },
      slots: {
        'empty-state': (slotProps: { search: string }) =>
          h('span', { 'data-testid': 'grid-empty-search' }, slotProps.search || '暂无数据'),
      },
    })

    // When 输入一个无匹配记录的搜索词。
    await wrapper.find('input[placeholder="搜索当前列表"]').setValue('不存在的企业')

    // Then 调用方能够显示正确的搜索无结果状态。
    expect(wrapper.get('[data-testid="grid-empty-search"]').text()).toBe('不存在的企业')
    wrapper.unmount()
  })

  // 场景：列表页面可按查询结果提供不同的空状态，而不是固定显示暂无数据。
  it('在无数据时渲染调用方提供的空状态', () => {
    // Given 一个没有记录的数据表格，并提供查询无结果状态。
    const wrapper = mount(ZDataGrid, {
      props: { data: [], columns: [{ accessorKey: 'name', header: '名称' }] },
      slots: { 'empty-state': '<div role="status">未找到匹配记录</div>' },
    })

    // When 表格渲染空数据行。
    // Then 显示调用方的状态内容，不再固定输出暂无数据。
    expect(wrapper.get('tbody').text()).toContain('未找到匹配记录')
    expect(wrapper.get('tbody').text()).not.toContain('暂无数据')
  })

  // 场景：列表搜索应由 TanStack Table 过滤行模型并同步记录数。
  it('使用全局筛选过滤数据并更新记录数', async () => {
    // Given 列表中有 Alpha 与 Beta 两条记录
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'Alpha' }, { name: 'Beta' }],
        columns: [{ accessorKey: 'name', header: '企业名称' }],
      },
    })
    // When 用户搜索 Beta
    await wrapper.find('input[placeholder="搜索当前列表"]').setValue('Beta')
    // Then 仅显示匹配记录，计数同步为一条
    expect(wrapper.find('tbody').text()).toContain('Beta')
    expect(wrapper.find('tbody').text()).not.toContain('Alpha')
    expect(wrapper.text()).toContain('共 1 条')
  })

  // 场景：普通数据行只提供悬停反馈，不因单击或双击整行而跳转。
  it('普通单元格行不触发行级导航', async () => {
    // Given 数据表格显示普通记录
    const wrapper = mount(ZDataGrid, { props: { data: [{ name: '采购订单' }], columns: [{ accessorKey: 'name', header: '名称' }] } })
    // When 用户单击并双击普通单元格
    await wrapper.find('tbody tr').trigger('click')
    await wrapper.find('tbody tr').trigger('dblclick')
    // Then 表格不发出行导航事件，行仅保留悬停样式
    expect(wrapper.emitted('row-activate')).toBeUndefined()
    expect(wrapper.find('tbody tr').classes()).toContain('hover:bg-ztx-surface-warm')
  })

  // 场景：列表列宽可拖动调整，并按列表键保存到本地设置。
  it('支持可调整列宽并提供持久化键', () => {
    // Given 一个带列表设置键的数据表格
    const wrapper = mount(ZDataGrid, { props: { storageKey: 'ztx:list-layout:local:purchase_order', pinnedColumns: ['name', 'supplier'], data: [{ name: 'PO-1', supplier: 'S-1' }], columns: [{ accessorKey: 'name', header: '订单号' }, { accessorKey: 'supplier', header: '供应商' }] } })
    // When 表格渲染
    // Then 列标题提供拖动手柄，指定冻结列保持 sticky
    expect(wrapper.findAll('.column-resize-handle')).toHaveLength(2)
    for (const handle of wrapper.findAll('.column-resize-handle')) {
      expect(handle.classes()).toContain('ztx-focus-ring')
      expect(handle.classes()).not.toContain('focus-visible:ring-2')
    }
    expect(wrapper.find('th[data-column-id="name"]').attributes('style')).toContain('position: sticky')
    expect(wrapper.find('th[data-column-id="supplier"]').attributes('style')).toContain('position: sticky')
  })

  // 场景：表格组件应提供统一的滚动容器和表格样式。
  it('使用表格模型处理排序、分页与选择计数', async () => {
    // Given 列表有两条记录且每页只显示一条
    const wrapper = mount(ZDataGrid, {
      props: {
        pageSize: 1,
        showRowNumber: true,
        data: [{ name: 'Zeta' }, { name: 'Alpha' }],
        columns: [{ accessorKey: 'name', header: '企业名称', enableSorting: true }],
      },
    })
    // When 按名称排序并检查表头 / 行选择框的键盘焦点，再选择当前行
    const selectionInputs = wrapper.findAll('input.ztx-checkbox-input')
    expect(selectionInputs).toHaveLength(2)
    for (const input of selectionInputs) expect(input.classes()).toContain('ztx-focus-ring')
    await wrapper.find('thead button').trigger('click')
    expect(wrapper.find('th[data-column-id="name"]').attributes('aria-sort')).toBe('ascending')
    await wrapper.find('tbody input[type="checkbox"]').setValue(true)
    // Then 第一条为排序后的Alpha，已选数量为一条
    expect(wrapper.find('tbody').text()).toContain('Alpha')
    expect(wrapper.findAll('tbody tr')[0]?.findAll('td')[0]?.text()).toBe('1')
    expect(wrapper.text()).toContain('已选 1 条')
    // When 切换到下一页
    const nextPage = wrapper.findAll('button').find(button => button.text().includes('下一页'))
    expect(nextPage).toBeDefined()
    await nextPage!.trigger('click')
    // Then 下一页显示Zeta，且行号跨本地分页连续。
    expect(wrapper.find('tbody').text()).toContain('Zeta')
    expect(wrapper.findAll('tbody tr')[0]?.findAll('td')[0]?.text()).toBe('2')
  })
  // 场景：每页条数改变后，本地 TanStack 分页重回第一页且显示新的记录窗口。
  it('通过共享分页器调整每页条数并重置到第一页', async () => {
    // Given 本地表格共有三条记录，每页显示一条。
    const wrapper = mount(ZDataGrid, {
      props: {
        pageSize: 1,
        data: [{ name: 'Alpha' }, { name: 'Beta' }, { name: 'Gamma' }],
        columns: [{ accessorKey: 'name', header: '名称' }],
      },
    })
    const pagination = wrapper.findComponent(ZPagination)

    // When 用户切换到第二页并选择每页显示两条。
    pagination.vm.$emit('update:page', 2)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('tbody').text()).toContain('Beta')
    pagination.vm.$emit('update:pageSize', 2)
    await wrapper.vm.$nextTick()

    // Then DataGrid 自己重置到第一页，并显示前两条数据。
    expect(wrapper.find('tbody').text()).toContain('Alpha')
    expect(wrapper.find('tbody').text()).toContain('Beta')
    expect(wrapper.find('tbody').text()).not.toContain('Gamma')
    expect(wrapper.text()).toContain('第 1 / 2 页')
  })

  // 场景：工作区标签重新激活后，已选记录即使暂时不在当前页也应保留。
  it('在重新加载的当前页之外保留已选记录', async () => {
    // Given：列表当前页有两条记录，用户已选择第一条。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ id: 'row-1', name: 'PO-1' }, { id: 'row-2', name: 'PO-2' }],
        columns: [{ accessorKey: 'name', header: '订单号' }],
        preserveSelectionOnDataChange: true,
      },
    })
    await wrapper.find('tbody input[type="checkbox"]').setValue(true)
    expect(wrapper.emitted('selection-change')?.at(-1)).toEqual([1])

    // When：标签切回后服务端排序使已选记录暂时离开当前页。
    await wrapper.setProps({ data: [{ id: 'row-3', name: 'PO-3' }] })
    await flushPromises()

    // Then：已选数量与记录对象仍保留，且不会被当前页数据覆盖。
    expect(wrapper.emitted('selection-change')?.at(-1)).toEqual([1])
    expect(wrapper.emitted('selection-rows')?.at(-1)).toEqual([[{ id: 'row-1', name: 'PO-1' }]])

    // When：已选记录重新出现在当前页。
    await wrapper.setProps({ data: [{ id: 'row-1', name: 'PO-1 更新' }] })
    await flushPromises()

    // Then：复选框恢复勾选，缓存对象同步为最新记录。
    expect(wrapper.find('tbody input[type="checkbox"]').element).toHaveProperty('checked', true)
    expect(wrapper.emitted('selection-rows')?.at(-1)).toEqual([[{ id: 'row-1', name: 'PO-1 更新' }]])
    wrapper.unmount()
  })

  // 场景：DataGrid 重新挂载时从调用方持有的选择状态恢复已选记录。
  it('从父级选择状态恢复已选记录', () => {
    // Given：父级保存了跨工作区标签的已选记录，当前列表数据包含该记录。
    const selectedRows = [{ id: 'row-2', name: 'PO-2' }]
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ id: 'row-1', name: 'PO-1' }, { id: 'row-2', name: 'PO-2' }],
        columns: [{ accessorKey: 'name', header: '订单号' }],
        selectedRows,
      },
    })

    // When：DataGrid 根据父级记录 ID 初始化行选择状态。
    const rows = wrapper.findAll('tbody tr')

    // Then：对应记录复选框恢复勾选，其他记录保持未选。
    expect(rows[0]?.attributes('data-selected')).toBeUndefined()
    expect(rows[1]?.attributes('data-selected')).toBe('true')
    expect(rows[1]?.find('input[type="checkbox"]').element).toHaveProperty('checked', true)
    wrapper.unmount()
  })

  // 场景：服务端排序模式只发出排序意图，不在当前页本地重排数据。
  it('服务端排序模式将表头排序交给父级处理', async () => {
    // Given 数据表格启用手动排序
    const wrapper = mount(ZDataGrid, { props: { manualSorting: true, data: [{ name: 'Zeta' }, { name: 'Alpha' }], columns: [{ accessorKey: 'name', header: '名称', enableSorting: true }] } })
    // When 用户点击表头
    await wrapper.find('thead button').trigger('click')
    // Then 发出服务端排序事件且不在本地改变行顺序
    expect(wrapper.emitted('sort-change')).toHaveLength(1)
    expect(wrapper.find('tbody').text().indexOf('Zeta')).toBeLessThan(wrapper.find('tbody').text().indexOf('Alpha'))
  })
  // 场景：普通 accessor 列未声明自定义 renderer 时，DataGrid 应显示原始值。
  it('默认渲染普通 accessor 单元格值', () => {
    // Given：普通字段包含文本、日期、零值和空值，且没有自定义 cell renderer。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-2026-001', amount: 0, orderDate: '2026-12-14', emptyValue: null }],
        columns: [
          { accessorKey: 'name', header: '单据编号' },
          { accessorKey: 'amount', header: '金额' },
          { accessorKey: 'orderDate', header: '采购日期' },
          { accessorKey: 'emptyValue', header: '空值' },
        ],
      },
    })

    // When：DataGrid 渲染普通 accessor 列。
    // Then：每个单元格都显示 accessor 值，零值不能被误判为空值。
    expect(wrapper.find('td[data-column-id="name"]').text()).toBe('PO-2026-001')
    expect(wrapper.find('td[data-column-id="amount"]').text()).toBe('0')
    expect(wrapper.find('td[data-column-id="orderDate"]').text()).toBe('2026-12-14')
    expect(wrapper.find('td[data-column-id="emptyValue"]').text()).toBe('')
  })

  // 场景：长文本在表格中截断显示时，通过可聚焦触发器接入统一 ZTooltip。
  it('为截断的普通文本提供可访问的主题化提示', () => {
    // Given 一个超过单元格宽度的普通文本字段。
    const longText = '这是一个很长的采购订单备注，用于验证表格截断后仍可查看完整内容。'.repeat(2)
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ description: longText }],
        columns: [{ accessorKey: 'description', header: '备注', size: 120 }],
      },
    })

    // When DataGrid 渲染该字段。
    const cell = wrapper.get('td[data-column-id="description"] [tabindex="0"]')
    expect(cell.classes()).toContain('ztx-focus-ring')

    // Then 单元格保留截断样式、键盘可聚焦且不再依赖原生 title 提示。
    expect(cell.classes()).toContain('truncate')
    expect(cell.attributes('tabindex')).toBe('0')
    expect(cell.attributes('title')).toBeUndefined()
    expect(wrapper.get('td[data-column-id="description"]').text()).toBe(longText)
  })

  // 场景：列显式提供自定义 renderer 时，DataGrid 必须继续使用自定义展示。
  it('自定义 cell renderer 优先于默认值渲染', () => {
    // Given：列同时拥有 accessor 值和自定义 cell renderer。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-2026-002' }],
        columns: [{
          accessorKey: 'name',
          header: '单据编号',
          cell: ({ getValue }) => h('strong', String(getValue())),
        }],
      },
    })

    // When：DataGrid 渲染该列。
    // Then：自定义 renderer 的结果保留，不被默认 accessor 文本替代。
    expect(wrapper.find('td[data-column-id="name"] strong').text()).toBe('PO-2026-002')
  })
  
  // 场景：稳定垂直滚动条槽位不属于额外的水平滚动距离。
  it('按滚动容器内沿宽度判断横向滚动终点', async () => {
    // Given 一个预留 18px 垂直滚动条槽位的表格滚动区域。
    const wrapper = mount(ZDataGrid, {
      props: { data: [{ name: 'PO-1' }], columns: [{ accessorKey: 'name', header: '订单号' }] },
    })
    const region = wrapper.get('[data-testid="data-grid-scroll-region"]')
    const element = region.element as HTMLElement
    element.style.borderLeftWidth = '1px'
    element.style.borderRightWidth = '1px'
    Object.defineProperties(element, {
      scrollWidth: { configurable: true, value: 500 },
      clientWidth: { configurable: true, value: 300 },
      offsetWidth: { configurable: true, value: 320 },
      scrollLeft: { configurable: true, writable: true, value: 170 },
    })

    // When 内容滚动到真实最大值之前一像素，Then 仍提示可以继续横向滚动。
    await region.trigger('scroll')
    expect(wrapper.text()).toContain('可横向滚动查看全部字段')

    // When 内容滚动到浏览器实际可到达的最右端（scrollLeft + offsetWidth - border），Then 提示应切换到最右端状态。
    element.scrollLeft = 182
    await region.trigger('scroll')
    expect(wrapper.text()).toContain('已到最右侧，可向左滚动查看')
    wrapper.unmount()
  })

  // 场景：数据表格滚动区域应能通过键盘访问，并向辅助技术说明横向滚动用途。
  it('提供可访问的表格滚动区域', () => {
    // Given 一个可能需要横向滚动的数据表格。
    const wrapper = mount(ZDataGrid, {
      props: { data: [{ name: 'PO-1' }], columns: [{ accessorKey: 'name', header: '订单号' }] },
    })

    // When 读取表格滚动区域。
    const region = wrapper.get('[data-testid="data-grid-scroll-region"]')

    // Then 区域可聚焦，并具有清晰的辅助技术名称。
    expect(region.attributes('role')).toBe('region')
    expect(region.attributes('tabindex')).toBe('0')
    expect(region.attributes('aria-label')).toBe('数据表格，可横向滚动查看全部字段')
    expect(region.classes()).toContain('ztx-focus-ring')
    expect(region.classes()).not.toContain('focus-visible:ring-2')
  })

  // 场景：列宽调整手柄应支持键盘方向键，并同步更新可访问的当前宽度。
  it('通过键盘方向键调整列宽并持久化设置', async () => {
    // Given 一个默认宽度为 160px 的可调整列和独立的列表布局存储键。
    const storageKey = 'ztx:test:grid-keyboard-resize'
    localStorage.removeItem(storageKey)
    const props = {
      storageKey,
      data: [{ name: 'PO-1' }],
      columns: [{ accessorKey: 'name', header: '订单号', enableResizing: true }],
    }
    const wrapper = mount(ZDataGrid, { props })
    const handle = wrapper.get('.column-resize-handle')
    expect(handle.attributes('aria-valuenow')).toBe('160')

    // When 用户聚焦列宽手柄并按向右键。
    await handle.trigger('keydown', { key: 'ArrowRight' })

    // Then 列宽增加 16px，aria-valuenow 和本地设置均保存新尺寸。
    expect(handle.attributes('aria-valuenow')).toBe('176')
    expect(wrapper.get('th[data-column-id="name"]').attributes('style')).toContain('176px')
    expect(JSON.parse(localStorage.getItem(storageKey) ?? '{}')).toMatchObject({ name: 176 })
    wrapper.unmount()

    // When 用户重新打开同一个列表。
    const restored = mount(ZDataGrid, { props })

    // Then 列宽从本地设置恢复。
    expect(restored.get('th[data-column-id="name"]').attributes('style')).toContain('176px')
    restored.unmount()
    localStorage.removeItem(storageKey)
  })

  // 场景：金额、数量等数值列右对齐并使用等宽数字，日期列居中并使用等宽数字。
  it('根据列元数据应用语义对齐和等宽数字', () => {
    // Given 金额与日期列分别声明 right/center 对齐和 tabular numbers。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ amount: 1234.5, orderDate: '2026-12-14' }],
        columns: [
          { accessorKey: 'amount', header: '订单金额', meta: { align: 'right', tabularNums: true } },
          { accessorKey: 'orderDate', header: '采购日期', meta: { align: 'center', tabularNums: true } },
        ],
      },
    })

    // When DataGrid 渲染表头与单元格。
    const amountHeader = wrapper.find('th[data-column-id="amount"]')
    const amountCell = wrapper.find('td[data-column-id="amount"]')
    const dateHeader = wrapper.find('th[data-column-id="orderDate"]')
    const dateCell = wrapper.find('td[data-column-id="orderDate"]')

    // Then 表头和数据单元格保持相同的语义对齐，数值采用等宽数字。
    expect(amountHeader.classes()).toContain('text-right')
    expect(amountHeader.find('div').classes()).toContain('justify-end')
    expect(amountCell.classes()).toContain('text-right')
    expect(amountCell.find('div').classes()).toContain('tabular-nums')
    expect(dateHeader.classes()).toContain('text-center')
    expect(dateHeader.find('div').classes()).toContain('justify-center')
    expect(dateCell.classes()).toContain('text-center')
    expect(dateCell.find('div').classes()).toContain('tabular-nums')
  })

  // 场景：选中行应有独立于 Hover 的持续反馈，复选框应保留原生语义和可见焦点。
  it('为选中行提供持续状态并统一复选框交互反馈', async () => {
    // Given 一个包含可选择记录的表格。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-SELECTED' }],
        columns: [{ accessorKey: 'name', header: '订单号' }],
      },
    })

    // When 用户选择当前行。
    const checkbox = wrapper.get('tbody input[type="checkbox"]')
    await checkbox.setValue(true)

    // Then 行持续显示选中语义，复选框使用品牌色并提供键盘焦点反馈。
    const row = wrapper.get('tbody tr')
    expect(row.attributes('data-selected')).toBe('true')
    expect(row.classes()).toContain('bg-ztx-accent-soft')
    expect(checkbox.classes()).toContain('ztx-checkbox-input')
    expect(checkbox.classes()).not.toContain('accent-ztx-primary')
    expect(checkbox.classes()).not.toContain('focus-visible:ring-2')
    expect(wrapper.get('thead input[type="checkbox"]').classes()).toContain('ztx-checkbox-input')
  })

  // 场景：工作区标签重新激活后重新加载同一页数据，勾选状态应按记录 ID 保留，而不是按行序号错配。
  it('按稳定记录 ID 保留标签切回后的勾选，并移除已不存在的记录', async () => {
    // Given 两条带稳定 UUID 的记录，用户勾选第一条采购订单。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [
          { id: 'order-1', name: 'PO-001' },
          { id: 'order-2', name: 'PO-002' },
        ],
        columns: [{ accessorKey: 'name', header: '订单号' }],
      },
    })
    await wrapper.findAll('tbody input[type="checkbox"]')[0]!.setValue(true)
    expect(wrapper.findAll('tbody input[type="checkbox"]')[0]!.element).toHaveProperty('checked', true)

    // When 标签切回后，服务端重新返回同一页数据，但顺序变化且记录对象引用全部更新。
    await wrapper.setProps({
      preserveSelectionOnDataChange: true,
      data: [
        { id: 'order-2', name: 'PO-002（更新）' },
        { id: 'order-1', name: 'PO-001（更新）' },
      ],
    })
    await flushPromises()

    // Then 勾选跟随 order-1，而不是原来的第一行位置；父级收到新对象引用。
    const reorderedCheckboxes = wrapper.findAll('tbody input[type="checkbox"]')
    expect(reorderedCheckboxes[0]!.element).toHaveProperty('checked', false)
    expect(reorderedCheckboxes[1]!.element).toHaveProperty('checked', true)
    expect(wrapper.findAll('tbody tr')[1]!.attributes('data-selected')).toBe('true')
    expect(wrapper.emitted('selection-rows')?.at(-1)).toEqual([[{ id: 'order-1', name: 'PO-001（更新）' }]])

    // When 当前查询结果变化后，被选记录已不再属于结果集。
    await wrapper.setProps({
      preserveSelectionOnDataChange: false,
      data: [{ id: 'order-2', name: 'PO-002（更新）' }],
    })
    await flushPromises()

    // Then 不存在的记录被自动移除勾选，不能残留在已选数量中。
    expect(wrapper.findAll('tbody input[type="checkbox"]')[0]!.element).toHaveProperty('checked', false)
    expect(wrapper.emitted('selection-rows')?.at(-1)).toEqual([[]])
    wrapper.unmount()
  })

  // 场景：一般分页 / 筛选 / 刷新导致数据集变化时，未开启标签恢复标记必须清空勾选。
  it('普通数据集变化仍清空行选择', async () => {
    // Given 用户勾选一条记录，且未启用标签切回的选择保留标记。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ id: 'order-1', name: 'PO-001' }],
        columns: [{ accessorKey: 'name', header: '订单号' }],
      },
    })
    await wrapper.find('tbody input[type="checkbox"]').setValue(true)

    // When 用户翻页、筛选或刷新后，列表收到新的数据集。
    await wrapper.setProps({ data: [{ id: 'order-1', name: 'PO-001（刷新）' }] })
    await flushPromises()

    // Then 默认行为保持不变：旧勾选清空。
    expect(wrapper.find('tbody input[type="checkbox"]').element).toHaveProperty('checked', false)
    expect(wrapper.emitted('selection-rows')?.at(-1)).toEqual([[]])
    wrapper.unmount()
  })

  // 场景：表格表头复选框复用 ZCheckbox，部分选中时呈现 indeterminate。
  it('通过共享复选框呈现表格部分选中状态', async () => {
    // Given 一个包含两行的表格，初始均未选中。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-1' }, { name: 'PO-2' }],
        columns: [{ accessorKey: 'name', header: '订单号' }],
        showPagination: false,
      },
    })
    const headerCheckbox = wrapper.get('thead input[type="checkbox"]')
    const firstRowCheckbox = wrapper.get('tbody input[type="checkbox"]')

    // When 用户只选中第一行。
    await firstRowCheckbox.setValue(true)

    // Then 表头复选框进入原生 indeterminate 和读屏 mixed 状态。
    expect((headerCheckbox.element as HTMLInputElement).indeterminate).toBe(true)
    expect(headerCheckbox.attributes('aria-checked')).toBe('mixed')

    // When 用户勾选表头复选框。
    await headerCheckbox.setValue(true)

    // Then 当前页全部行被选中，混合状态解除。
    expect((headerCheckbox.element as HTMLInputElement).indeterminate).toBe(false)
    expect(wrapper.get('tbody input[type="checkbox"]').element).toHaveProperty('checked', true)
    wrapper.unmount()
  })

  // 场景：排序列应以强调色区分当前方向，未排序列保持低强调提示。
  it('区分当前排序指示与未排序提示', async () => {
    // Given 一个支持排序的列。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-1' }],
        columns: [{ accessorKey: 'name', header: '订单号', enableSorting: true }],
      },
    })

    // When 用户启用升序排序。
    await wrapper.get('thead button').trigger('click')

    // Then 当前排序方向使用强调色，ARIA 排序语义同步为升序。
    const indicator = wrapper.get('thead button span[aria-hidden="true"]')
    expect(indicator.text()).toBe('↑')
    expect(indicator.classes()).toContain('text-ztx-primary')
    expect(wrapper.get('th[data-column-id="name"]').attributes('aria-sort')).toBe('ascending')
  })


  // 场景：冻结业务列应避开左侧选择列，并在表头和数据行保持一致的固定位置。
  it('按列宽累计计算冻结列偏移并区分表头与单元格层级', () => {
    // Given 表格包含选择列、订单号列和供应商列，后两列均配置为冻结列。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ orderNo: 'PO-1', supplier: '供应商甲' }],
        pinnedColumns: ['orderNo', 'supplier'],
        showRowNumber: true,
        columns: [
          { accessorKey: 'orderNo', header: '订单号', size: 120 },
          { accessorKey: 'supplier', header: '供应商', size: 200 },
          { accessorKey: 'status', header: '状态', size: 100 },
        ],
      },
    })

    // When 读取冻结列对应的表头和数据单元格样式。
    const orderHeader = wrapper.get('th[data-column-id="orderNo"]')
    const supplierHeader = wrapper.get('th[data-column-id="supplier"]')
    const orderCell = wrapper.get('td[data-column-id="orderNo"]')
    const supplierCell = wrapper.get('td[data-column-id="supplier"]')

    // Then 首个业务冻结列避开 32px 行号列与 32px 选择列，后续冻结列按前序列宽累计偏移。
    expect(orderHeader.attributes('style')).toContain('left: var(--ztx-grid-leading-width)')
    expect(supplierHeader.attributes('style')).toContain('left: calc(var(--ztx-grid-leading-width) + 120px)')
    expect(orderCell.attributes('style')).toContain('left: var(--ztx-grid-leading-width)')
    expect(supplierCell.attributes('style')).toContain('left: calc(var(--ztx-grid-leading-width) + 120px)')

    // Then 表头冻结层级高于普通内容层级，且表头与单元格均保持 sticky。
    expect(orderHeader.attributes('style')).toContain('position: sticky')
    expect(orderHeader.attributes('style')).toContain('var(--ztx-layer-navigation)')
    expect(supplierCell.attributes('style')).toContain('position: sticky')
    expect(supplierCell.attributes('style')).toContain('var(--ztx-layer-content)')
  })

  // 场景：列宽调整必须遵守列定义的最小值和最大值，不能因键盘操作突破边界。
  it('键盘调整列宽时限制在列定义的尺寸范围内', async () => {
    // Given 一个宽度为 176px、最大宽度为 180px 的可调整列。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-1' }],
        columns: [{ accessorKey: 'name', header: '订单号', size: 176, minSize: 100, maxSize: 180 }],
      },
    })
    const handle = wrapper.get('.column-resize-handle')

    // When 用户继续向右调整超过最大宽度。
    await handle.trigger('keydown', { key: 'ArrowRight' })

    // Then 宽度被限制为 180px；继续向左时仍不得低于最小宽度。
    expect(handle.attributes('aria-valuenow')).toBe('180')
    await handle.trigger('keydown', { key: 'ArrowLeft' })
    expect(handle.attributes('aria-valuenow')).toBe('164')
    wrapper.unmount()
  })

  // 场景：排序提示应准确呈现升序、降序和取消排序三个状态。
  it('循环呈现升序、降序和未排序状态', async () => {
    // Given 一个支持排序的列。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'Alpha' }, { name: 'Beta' }],
        columns: [{ accessorKey: 'name', header: '名称', enableSorting: true }],
      },
    })
    const sortButton = wrapper.get('thead button')

    // When 用户依次切换排序方向并取消排序。
    await sortButton.trigger('click')
    expect(wrapper.get('th[data-column-id="name"]').attributes('aria-sort')).toBe('ascending')
    expect(sortButton.text()).toContain('↑')
    await sortButton.trigger('click')
    expect(wrapper.get('th[data-column-id="name"]').attributes('aria-sort')).toBe('descending')
    expect(sortButton.text()).toContain('↓')
    await sortButton.trigger('click')

    // Then 表头恢复未排序提示，ARIA 状态也恢复为 none。
    expect(wrapper.get('th[data-column-id="name"]').attributes('aria-sort')).toBe('none')
    expect(sortButton.find('span[aria-hidden="true"]').exists()).toBe(false)
  })


  // 场景：表头使用渲染函数时，列宽调整手柄仍应提供稳定且可理解的可访问名称。
  it('为函数式表头使用列标识生成列宽调整名称', () => {
    // Given 一个通过渲染函数显示标题的可调整列。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ supplier: '供应商甲' }],
        columns: [{
          accessorKey: 'supplier',
          header: () => h('span', '供应商'),
        }],
      },
    })

    // When 读取列宽调整手柄的可访问名称。
    const handle = wrapper.get('.column-resize-handle')

    // Then 名称使用稳定的列标识，不暴露函数源码。
    expect(handle.attributes('aria-label')).toBe('调整supplier列宽')
    expect(handle.attributes('aria-label')).not.toContain('function')
  })

  // 场景：列表行号固定在最左侧复选框之前，并在服务端翻页时保持连续。
  it('将连续行号固定显示在复选框之前', () => {
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'Alpha' }, { name: 'Beta' }],
        columns: [{ accessorKey: 'name', header: '名称' }],
        showRowNumber: true,
        showPagination: false,
        rowNumberOffset: 20,
      },
    })
    const headerCells = wrapper.findAll('thead th')
    expect(headerCells[0]?.text()).toBe('#')
    expect(headerCells[1]?.find('input[type="checkbox"]').exists()).toBe(true)
    const firstRow = wrapper.findAll('tbody tr')[0]!
    expect(firstRow.findAll('td')[0]?.text()).toBe('21')
    expect(firstRow.findAll('td')[1]?.find('input[type="checkbox"]').exists()).toBe(true)
    expect(firstRow.findAll('td')[0]?.classes()).toContain('sticky')
    expect(firstRow.findAll('td')[0]?.classes()).toContain('left-0')
    expect(firstRow.findAll('td')[0]?.attributes('style')).toContain('width: var(--ztx-grid-row-number-width)')
    expect(firstRow.findAll('td')[1]?.attributes('style')).toContain('left: var(--ztx-grid-row-number-width)')
    expect(firstRow.findAll('td')[1]?.attributes('style')).toContain('width: var(--ztx-grid-utility-width)')
    expect(headerCells[0]?.attributes('style')).toContain('width: var(--ztx-grid-row-number-width)')
    expect(headerCells[1]?.attributes('style')).toContain('width: var(--ztx-grid-utility-width)')
    expect(firstRow.findAll('td')[0]?.classes()).toContain('ztx-grid-utility-cell')
    expect(firstRow.findAll('td')[0]?.classes()).toContain('bg-ztx-surface-soft')
    expect(firstRow.findAll('td')[1]?.classes()).toContain('ztx-grid-utility-cell')
    expect(headerCells[0]?.classes()).toContain('top-0')
    expect(headerCells[1]?.classes()).toContain('top-0')
    expect(wrapper.findAll('colgroup col')).toHaveLength(4)
    expect(wrapper.findAll('colgroup col.ztx-grid-fill-column')).toHaveLength(1)
    expect(wrapper.findAll('colgroup col')[0]?.attributes('style')).toContain('width: var(--ztx-grid-row-number-width)')
    expect(wrapper.findAll('colgroup col')[1]?.attributes('style')).toContain('width: var(--ztx-grid-utility-width)')
  })


  // 场景：不同业务列表必须复用完全相同的行号列与复选框列宽度，不受业务列定义影响。
  it('在不同列配置下使用同一响应式结构列尺寸变量', () => {
    // Given 两个业务字段结构不同的列表，均启用行号列。
    const wrappers = [
      mount(ZDataGrid, {
        props: {
          data: [{ orderNo: 'PO-1', supplier: '供应商甲' }],
          columns: [{ accessorKey: 'orderNo', header: '订单号', size: 120 }],
          showRowNumber: true,
        },
      }),
      mount(ZDataGrid, {
        props: {
          data: [{ code: 'SUP-1', name: '供应商甲', status: '启用' }],
          columns: [
            { accessorKey: 'code', header: '供应商编号', size: 180 },
            { accessorKey: 'name', header: '供应商名称', size: 260 },
            { accessorKey: 'status', header: '状态', size: 100 },
          ],
          showRowNumber: true,
        },
      }),
    ]

    // When：分别读取表头、数据单元格与 colgroup 的结构列。
    // Then：两种列表中的行号列和复选框列均使用同一尺寸变量，由桌面 / 触控媒体规则决定实际尺寸。
    for (const wrapper of wrappers) {
      const utilityColumns = wrapper.findAll('.ztx-grid-utility-column')
      expect(utilityColumns.length).toBeGreaterThanOrEqual(6)
      expect(utilityColumns.every(column => {
        const style = column.attributes('style') ?? ''
        return style.includes('width: var(--ztx-grid-') &&
          style.includes('min-width: var(--ztx-grid-') &&
          style.includes('max-width: var(--ztx-grid-')
      })).toBe(true)
      expect(wrapper.findAll('colgroup col.ztx-grid-utility-column')).toHaveLength(2)
      expect(wrapper.findAll('colgroup col.ztx-grid-fill-column')).toHaveLength(1)
      wrapper.unmount()
    }
  })



  // 场景：行号位数增加时只扩展行号列，选择列保持固定宽度。
  it('根据最大行号位数弹性调整行号列宽度', () => {
    // Given 当前列表行号从 98 开始并显示多行数据。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
        columns: [{ accessorKey: 'name', header: '名称' }],
        showRowNumber: true,
        showPagination: false,
        rowNumberOffset: 98,
      },
    })
    const rowNumber = wrapper.get('thead th[aria-label="行号"]')
    const selection = wrapper.get('thead th:not([aria-label="行号"])')
    // Then 行号列宽度由三位数决定，选择列仍使用固定结构列宽度。
    expect(rowNumber.attributes('style')).toContain('width: var(--ztx-grid-row-number-width)')
    expect(selection.attributes('style')).toContain('width: var(--ztx-grid-utility-width)')
    expect(wrapper.get('[data-testid="data-grid-scroll-region"]').attributes('style')).toContain('--ztx-grid-row-number-width: 48px')
  })

  // 场景：未排序表头不显示箭头，只有实际排序时才显示轻量方向标记。
  it('未排序时隐藏排序箭头，排序后才显示方向', async () => {
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ name: 'PO-1' }],
        columns: [{ accessorKey: 'name', header: '订单号', enableSorting: true }],
      },
    })
    const button = wrapper.get('thead button')
    expect(button.find('span[aria-hidden="true"]').exists()).toBe(false)
    await button.trigger('click')
    expect(button.find('span[aria-hidden="true"]').text()).toBe('↑')
  })

  // 场景：没有行号列时，选择列仍贴住最左侧，业务冻结列从选择列之后开始。
  it('未启用行号时选择列保持左侧起点且冻结业务列不重叠', () => {
    // Given 一个只显示复选框列和冻结业务列的列表。
    const wrapper = mount(ZDataGrid, {
      props: {
        data: [{ code: 'SUP-001' }],
        columns: [{ accessorKey: 'code', header: '供应商编号', size: 144 }],
        pinnedColumns: ['code'],
        showRowNumber: false,
      },
    })

    // When：读取选择列表头、选择列单元格和第一个业务冻结列。
    const selectionHeader = wrapper.get('thead th')
    const selectionCell = wrapper.get('tbody td:nth-child(1)')
    const businessHeader = wrapper.get('th[data-column-id="code"]')
    const businessCell = wrapper.get('td[data-column-id="code"]')

    // Then：选择列从最左侧开始，业务冻结列避开选择列的响应式宽度。
    expect(selectionHeader.attributes('style')).toContain('left: 0px')
    expect(selectionCell.attributes('style')).toContain('left: 0px')
    expect(businessHeader.attributes('style')).toContain('left: var(--ztx-grid-leading-width)')
    expect(businessCell.attributes('style')).toContain('left: var(--ztx-grid-leading-width)')
    wrapper.unmount()
  })


  // 场景：服务端列表关闭本地分页时，不能被 DataGrid 默认的 100 行页大小截断。
  it('在无本地分页模式下渲染全部传入记录', () => {
    // Given 服务端已返回 125 条记录，表格原本配置的页大小仍为 100。
    const rows = Array.from({ length: 125 }, (_, index) => ({ name: 'ROW-' + (index + 1) }))
    const wrapper = mount(ZDataGrid, {
      props: {
        data: rows,
        columns: [{ accessorKey: 'name', header: '名称' }],
        pageSize: 100,
        showPagination: false,
        showSummary: false,
      },
    })

    // When DataGrid 以无本地分页模式渲染服务端结果。
    // Then 第 101 至第 125 条仍全部显示，不受内部页大小影响。
    expect(wrapper.findAll('tbody tr')).toHaveLength(125)
    expect(wrapper.find('tbody').text()).toContain('ROW-125')
    wrapper.unmount()
  })
})
