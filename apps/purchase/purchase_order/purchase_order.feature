Feature: 采购订单 Document Runtime

  Scenario: 加载有效的采购订单元数据
    Given 原型 HTTP 服务已启动
    When 客户端请求采购订单元数据
    Then Runtime 返回有效的元数据定义
    And 元数据包含采购订单主表和明细表映射

  Scenario: 创建采购订单并保存明细
    Given 有效的采购订单元数据和有效的供应商、币种、物料及单位标识
    When 客户端通过 Document Runtime 创建包含采购明细的采购订单
    Then 采购订单主表和明细应在同一事务中保存
    And 每条采购明细具有稳定 ID
    And Runtime 返回计算后的订单总金额

  Scenario: 拒绝非法采购数量
    Given 采购订单包含数量为零的明细
    When 客户端请求保存采购订单
    Then Runtime 应拒绝保存
    And 错误应定位到对应明细的 quantity 字段

  Scenario: 使用旧版本更新采购订单
    Given 一张版本号为 2 的草稿采购订单
    When 客户端使用版本号为 1 的数据更新订单
    Then Runtime 应返回版本冲突
    And 不得覆盖已保存的数据

  Scenario: 服务端分页查询采购订单
    Given 数据库中存在多张采购订单
    When 客户端请求第 1 页且每页 20 条
    Then Runtime 应返回服务端分页结果和总记录数
