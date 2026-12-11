package com.ztx.erp.extensions.quality

import com.ztx.erp.purchase.purchaseorder.PurchaseOrder
import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.ZExtend
import com.ztx.erp.runtime.ZOverride
import com.ztx.erp.runtime.ZRoute
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

@ZOverride("Purchase Order")
class PurchaseOrderTestOverride : PurchaseOrder() {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["purchaseOrderOverridden"] = true
        super.validate(document, context)
    }
}

@ZExtend("Purchase Order", priority = 10)
class PurchaseOrderAuditExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "audit"
    }
}

@ZExtend("Purchase Order", priority = 20)
class PurchaseOrderQualityExtension : DocumentBehaviorExtension {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["qualityExtensionValidated"] = true
    }

    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "quality"
    }
}

@ZExtend("Purchase Order", priority = 30)
class PurchaseOrderFailureProbeExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        if (document.getBoolean("_test_fail_extension") == true) {
            throw DocumentValidationException("测试扩展拒绝保存", "items", "EXTENSION_REJECTED")
        }
    }
}


@ZExtend("Purchase Order", priority = 40)
class PurchaseOrderApiFailureExtension : DocumentBehaviorExtension {
    @ZRoute(method = "POST", path = "/api/v1/test/purchase-orders/:id/reject")
    fun reject(context: ApiContext): Future<JsonObject> =
        Future.failedFuture(
            DocumentValidationException(
                "测试自定义 API 返回业务校验错误",
                "items",
                "API_BUSINESS_REJECTED",
            ),
        )
}

class PurchaseOrderExtensionsTest {
    @Test
    fun crossModuleExtensionsAndOverrideAreDiscoveredFromClasspath() {
        // Given：采购订单主业务类、默认替换类和两个组合扩展均在测试类路径中。
        val registry = DocumentBehaviorRegistry.discover(MetadataRegistry.loadAll())
        val context = DocumentContext(RequestContext.prototype())
        val document =
            JsonObject().put(
                "items",
                JsonArray().add(JsonObject().put("quantity", 1).put("unit_price", 2)),
            )

        // When：执行采购订单校验和保存前扩展。
        registry.validate("Purchase Order", document, context)
        registry.beforeSave("Purchase Order", document, context)

        // Then：替换类和扩展均被调用，且扩展顺序稳定。
        assertTrue(context.attributes["purchaseOrderOverridden"] == true)
        assertTrue(context.attributes["qualityExtensionValidated"] == true)
        assertEquals(listOf("audit", "quality"), context.attributes["extensionOrder"])
    }

}
