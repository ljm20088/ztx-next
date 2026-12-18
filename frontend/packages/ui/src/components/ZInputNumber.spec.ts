import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZInputNumber from './ZInputNumber.vue'

describe('ZInputNumber', () => {
  // 场景：ERP 数值输入以十进制字符串保存，聚焦编辑不插入千分位，失焦展示分组。
  it('保留十进制精度并在失焦后格式化千分位', async () => {
    // Given 一个保留两位精度的金额输入。
    const wrapper = mount(ZInputNumber, { props: { modelValue: '1234.5', precision: 2 } })
    const input = wrapper.get('input')

    // Then 初始展示千分位；聚焦后切换为便于编辑的原始字符串。
    expect((input.element as HTMLInputElement).value).toBe('1,234.5')
    await input.trigger('focus')
    expect((input.element as HTMLInputElement).value).toBe('1234.5')

    // When 输入超过两位小数的数值。
    await input.setValue('-12345.678')

    // Then 精度受配置约束，且负数仍被保留为字符串。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['-12345.67'])
    expect((input.element as HTMLInputElement).value).toBe('-12345.67')
    // When 父组件收到受控更新，Then 子组件以最新值格式化展示。
    await wrapper.setProps({ modelValue: '-12345.67' })
    await input.trigger('blur')
    expect((input.element as HTMLInputElement).value).toBe('-12,345.67')
    wrapper.unmount()
  })

  // 场景：空值与数值零必须保持不同模型值。
  it('区分空值和零值', async () => {
    // Given 一个初始为空的数字输入框。
    const wrapper = mount(ZInputNumber, { props: { modelValue: '' } })
    const input = wrapper.get('input')

    // When 输入零，再清空输入框。
    await input.setValue('0')
    await wrapper.setProps({ modelValue: '0' })
    await input.setValue('')

    // Then 空值发出空字符串，不被错误转换成零。
    expect(wrapper.emitted('update:modelValue')).toEqual([['0'], ['']])
    expect(wrapper.emitted('valueChange')).toEqual([['0'], ['']])
  })

  // 场景：步进运算使用 BigInt 对齐十进制位数，不能引入浮点误差并遵守边界。
  it('精确步进并限制最小值与最大值', async () => {
    // Given 当前为 0.09，允许范围是 0 至 0.10，步进 0.01。
    const wrapper = mount(ZInputNumber, {
      props: { modelValue: '0.09', precision: 2, step: '0.01', min: '0', max: '0.10', showStepper: true },
    })
    const input = wrapper.get('input')

    // When 用户点击增加数值。
    await wrapper.get('button[aria-label="增加数值"]').trigger('click')

    // Then 结果精确为 0.10，超过上限的步进被禁用。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['0.10'])
    await wrapper.setProps({ modelValue: '0.10' })
    expect(wrapper.get('button[aria-label="增加数值"]').attributes('disabled')).toBeDefined()

    // When 用户使用键盘向下步进。
    await input.trigger('focus')
    await input.trigger('keydown', { key: 'ArrowDown' })

    // Then 仍精确保留两位步长。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['0.09'])
    expect(wrapper.get('button[aria-label="减少数值"]').attributes('disabled')).toBeUndefined()
  })

  // 场景：粘贴带千分位的值时，应移除分隔符并保留小数。
  it('支持粘贴千分位数字', async () => {
    // Given 一个数字输入框与带分组符号的剪贴板文本。
    const wrapper = mount(ZInputNumber, { props: { modelValue: '' } })
    const input = wrapper.get('input')
    const clipboardData = { getData: () => '1,234,567.89' }

    // When 输入框获得焦点并粘贴数值。
    await input.trigger('focus')
    await input.trigger('paste', { clipboardData })

    // Then 模型保存未分组的精确字符串。
    expect(wrapper.emitted('update:modelValue')).toEqual([['1234567.89']])
    expect((input.element as HTMLInputElement).value).toBe('1234567.89')
  })

  // 场景：越界输入应暴露校验语义，但不会偷偷修改业务值。
  it('越界时标记错误，不擅自改写用户输入', async () => {
    // Given 金额最大值为 100。
    const wrapper = mount(ZInputNumber, { props: { modelValue: '120', max: '100' } })

    // Then 控件明确暴露错误语义，但保留用户原值供表单验证提示。
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('input').classes()).toContain('border-ztx-danger')
    expect(wrapper.get('input').classes()).toContain('ztx-control-focus')
    expect(wrapper.get('input').element).toHaveProperty('value', '120')
  })

  // 场景：只读输入不可修改或步进，并把只读语义传递给原生控件。
  it('保留只读与禁用状态', () => {
    // Given 一个只读且显示步进的控件。
    const wrapper = mount(ZInputNumber, { props: { modelValue: '12.50', readonly: true, showStepper: true } })
    const input = wrapper.get('input')

    // Then 原生输入和步进按钮均不可修改数据。
    expect(input.attributes('readonly')).toBeDefined()
    expect(input.attributes('aria-readonly')).toBe('true')
    expect(wrapper.get('button[aria-label="增加数值"]').attributes('disabled')).toBeDefined()
  })
})
