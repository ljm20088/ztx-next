Feature: 采购订单元数据 Runtime

  Scenario: 加载有效的采购订单元数据
    Given 原型 HTTP 服务已启动
    When 客户端请求采购订单元数据
    Then Runtime 返回有效的元数据定义
