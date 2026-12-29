import { describe, expect, it } from 'vitest'
import { findFeature, findNavigationTarget, menuModules, platformMenuModules } from './menu'
describe('三级导航菜单元数据',()=>{
 it('每个一级模块都包含二级分类和三级功能入口',()=>{
  // Given 平台工作区的菜单配置
  // When 检查每个一级模块及其分类
  // Then 每个二级分类至少包含一个具体功能，不存在第四级菜单结构
  expect(menuModules.length).toBeGreaterThan(0)
  for(const module of menuModules){
   expect(module.categories.length).toBeGreaterThan(0)
   for(const category of module.categories) expect(category.features.length).toBeGreaterThan(0)
  }
 })
 it('可通过路由找到三级功能定义',()=>{
  // Given 一个菜单中已配置的三级功能路由
  // When 按路由查找功能
  // Then 返回对应的可读标题和说明
  expect(findFeature('/developer/forms')?.label).toBe('表单设计器')
  expect(findFeature('/missing/path')).toBeUndefined()
 })
})

describe('当前路由对应的导航位置', () => {
  // 场景：平台字典管理必须属于平台菜单，而不是企业业务菜单。
  it('平台管理菜单提供独立的字典管理入口', () => {
    // Given 平台菜单模块已注册。
    const features = platformMenuModules
      .flatMap(module => module.categories)
      .flatMap(category => category.features)

    // When 查找平台字典管理路由。
    const dictionary = features.find(feature => feature.path === '/platform/dictionaries')

    // Then 平台管理员可通过字典管理入口进入控制面。
    expect(dictionary?.label).toBe('字典管理')
  })

  it('静态功能路由定位到所属一级模块和二级分类', () => {
    expect(findNavigationTarget('/developer/doctypes')).toEqual({
      moduleId: 'management',
      categoryId: 'low-code',
    })
    expect(findNavigationTarget('/platform/tenants')).toEqual({
      moduleId: 'platform',
      categoryId: 'platform-operations',
    })
  })

  it('采购单据列表与表单按 DocType 定位到对应菜单', () => {
    const expected = { moduleId: 'purchase', categoryId: 'purchase-work' }
    expect(findNavigationTarget('/developer/lists/purchase_order', 'purchase_order')).toEqual(expected)
    expect(findNavigationTarget('/developer/documents/PurchaseOrder/order-1', 'PurchaseOrder')).toEqual(expected)
  })

  it('供应商和物料档案定位到采购基础档案', () => {
    const expected = { moduleId: 'purchase', categoryId: 'purchase-files' }
    expect(findNavigationTarget('/developer/lists/supplier', 'supplier')).toEqual(expected)
    expect(findNavigationTarget('/developer/documents/Item/item-1', 'Item')).toEqual(expected)
  })

  it('生产工单定位到生产业务', () => {
    expect(findNavigationTarget('/developer/lists/work_order', 'work_order')).toEqual({
      moduleId: 'production',
      categoryId: 'production-work',
    })
  })

  it('报表详情与账户页面定位到相应分类', () => {
    expect(findNavigationTarget('/reports/inventory-summary')).toEqual({
      moduleId: 'reports',
      categoryId: 'business-analysis',
    })
    expect(findNavigationTarget('/tenant/account')).toEqual({
      moduleId: 'workspace',
      categoryId: 'preferences',
    })
  })

  it('当前范围不暴露企业组织和集团档案入口', () => {
    const paths = menuModules.flatMap(module => module.categories).flatMap(category => category.features).map(feature => feature.path)
    expect(paths.some(path => path.startsWith('/enterprise/companies') || path.startsWith('/enterprise/books') || path.startsWith('/enterprise/departments') || path.startsWith('/enterprise/group-master'))).toBe(false)
  })

  it('未配置导航入口的 DocType 不伪造业务归属', () => {
    expect(findNavigationTarget('/developer/lists/unknown', 'unknown')).toBeUndefined()
  })
})
