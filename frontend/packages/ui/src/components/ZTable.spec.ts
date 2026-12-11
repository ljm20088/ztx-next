import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { ZTable } from '@ztx/ui'

describe('ZTable', () => {
  // 场景：表格组件应提供统一的滚动容器和表格样式。
  it('统一包裹数据表格', () => {
    // Given 使用 ZTable 包裹表格内容
    const wrapper = mount(ZTable, { slots: { default: () => h('tbody', [h('tr', [h('td', '企业')])]) } })
    // When 组件完成渲染
    // Then 输出统一表格结构
    expect(wrapper.find('.ztx-table-wrap').exists()).toBe(true)
    expect(wrapper.find('.ztx-table tbody td').text()).toBe('企业')
  })
})
