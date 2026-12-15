<script setup lang="ts">
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZEmptyState from './ZEmptyState.vue'

describe('ZEmptyState', () => {
  // 场景：空列表、无搜索结果、加载失败和加载中必须提供不同语义。
  it('根据状态呈现对应标题、说明和辅助技术语义', () => {
    // Given 四种列表状态及其预期文案。
    const cases = [
      { kind: 'empty', title: '暂无数据', role: 'status', icon: 'inbox' },
      { kind: 'search', title: '未找到匹配记录', role: 'status', icon: 'search' },
      { kind: 'error', title: '加载失败', role: 'alert', icon: 'error' },
      { kind: 'loading', title: '正在加载', role: 'status', icon: 'loading' },
    ] as const

    // When 分别渲染四种状态。
    for (const item of cases) {
      const wrapper = mount(ZEmptyState, { props: { kind: item.kind } })

      // Then 标题、播报角色和图标语义均与状态一致。
      expect(wrapper.text()).toContain(item.title)
      expect(wrapper.get('[data-empty-state]').attributes('role')).toBe(item.role)
      expect(wrapper.get('[data-empty-icon]').attributes('data-icon')).toBe(item.icon)
      wrapper.unmount()
    }
  })

  // 场景：列表无搜索结果时应允许用户执行清除筛选等恢复操作。
  it('提供可访问的恢复操作插槽', async () => {
    // Given 一个无搜索结果状态和清除条件按钮。
    const wrapper = mount(ZEmptyState, {
      props: { kind: 'search' },
      slots: { action: '<button type="button">清除筛选</button>' },
    })

    // When 用户点击恢复操作。
    await wrapper.get('button').trigger('click')

    // Then 操作按钮可见且保持真实交互。
    expect(wrapper.get('button').text()).toBe('清除筛选')
    expect(wrapper.get('button').element.tagName).toBe('BUTTON')
  })
})
