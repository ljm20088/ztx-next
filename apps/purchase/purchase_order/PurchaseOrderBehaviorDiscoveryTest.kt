package com.ztx.erp.purchase.purchaseorder

import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.MetadataRegistry
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PurchaseOrderBehaviorDiscoveryTest {
    @Test
    fun `加载企业 Metadata 后应发现采购订单业务行为`() {
        // Given：按演示数据任务相同的方式加载企业 DocType Metadata。
        val metadata = MetadataRegistry.loadAll()

        // When：按 Runtime 默认方式发现 DocType Kotlin 业务行为。
        val behaviors = DocumentBehaviorRegistry.discover(metadata)

        // Then：采购订单必须注册业务行为，不能静默跳过 beforeSave 金额计算。
        assertTrue(behaviors.hasBehavior("Purchase Order"))
    }
}
