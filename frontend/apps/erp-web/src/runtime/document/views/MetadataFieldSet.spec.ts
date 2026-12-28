import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import MetadataFieldSet from './MetadataFieldSet.vue'

const metadata = {
  doctype: 'Platform Tenant',
  fields: [
    {
      name: 'code',
      label: '租户编码',
      type: 'Text',
      required: true,
      minLength: 2,
      maxLength: 40,
      pattern: '^[a-z][a-z0-9_-]{1,39}$',
      placeholder: '例如：acme',
    },
    {
      name: 'name',
      label: '租户名称',
      type: 'Text',
      required: true,
      minLength: 2,
      maxLength: 160,
      placeholder: '企业或客户名称',
    },
  ],
  views: {
    form: {
      sections: [{ label: '租户信息', fields: ['name', 'code'] }],
    },
  },
}

describe('MetadataFieldSet', () => {
  // 场景：字段集应遵循 Metadata 表单分区与字段顺序，不由页面手工排列。
  it('按 Metadata 顺序渲染字段并显示输入约束', () => {
    // Given 租户编码和租户名称按名称、编码顺序声明。
    const wrapper = mount(MetadataFieldSet, {
      props: {
        scopeKey: 'tenant',
        metadata,
        modelValue: { code: '', name: '' },
      },
    })

    // When 表单字段集完成渲染。
    const labels = wrapper.findAll('label').map(label => label.text().trim())

    // Then 字段顺序和输入约束均来自 Metadata。
    expect(wrapper.text()).toContain('租户信息')
    expect(labels).toEqual(['租户名称', '租户编码'])
    expect(wrapper.get('#metadata-command-code').attributes()).toMatchObject({
      required: '',
      minlength: '2',
      maxlength: '40',
      pattern: '^[a-z][a-z0-9_-]{1,39}$',
      placeholder: '例如：acme',
    })
  })

  // 场景：编辑基础字段时，字段集只发出新模型，不自行调用任何保存接口。
  it('更新字段值并保留模型中的其他字段', async () => {
    // Given 当前表单模型已有两个字段值。
    const wrapper = mount(MetadataFieldSet, {
      props: {
        scopeKey: 'tenant',
        metadata,
        modelValue: { code: '', name: 'Acme 制造' },
      },
    })

    // When 用户修改租户编码。
    await wrapper.get('#metadata-command-code').setValue('acme')

    // Then 组件发出合并后的表单模型，租户创建仍由页面命令处理。
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({
      code: 'acme',
      name: 'Acme 制造',
    })
  })

  // 场景：服务端字段校验错误应显示在对应 Metadata 字段下方。
  it('显示对应字段的服务端校验错误', () => {
    // Given 租户编码存在服务端校验错误。
    const wrapper = mount(MetadataFieldSet, {
      props: {
        scopeKey: 'tenant',
        metadata,
        modelValue: { code: 'bad code', name: 'Acme 制造' },
        errors: { code: '租户编码格式不正确' },
      },
    })

    // When 字段集渲染当前错误状态。
    // Then 错误消息与租户编码字段关联显示。
    expect(wrapper.get('#metadata-command-code-error').text()).toContain('租户编码格式不正确')
  })
})
