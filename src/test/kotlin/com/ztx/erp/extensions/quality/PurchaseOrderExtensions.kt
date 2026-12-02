package com.ztx.erp.extensions.quality

import com.ztx.erp.purchase.purchaseorder.PurchaseOrder
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.ZtxExtend
import com.ztx.erp.runtime.ZtxOverride
import com.ztx.erp.runtime.ZtxRoute
import io.vertx.core.Future
import io.vertx.core.json.JsonObject

@ZtxOverride("Purchase Order")
class PurchaseOrderTestOverride : PurchaseOrder() {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["purchaseOrderOverridden"] = true
        super.validate(document, context)
    }
}

@ZtxExtend("Purchase Order", priority = 10)
class PurchaseOrderAuditExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "audit"
    }
}

@ZtxExtend("Purchase Order", priority = 20)
class PurchaseOrderQualityExtension : DocumentBehaviorExtension {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["qualityExtensionValidated"] = true
    }

    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "quality"
    }
}

@ZtxExtend("Purchase Order", priority = 30)
class PurchaseOrderFailureProbeExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        if (document.getBoolean("_test_fail_extension") == true) {
            throw DocumentValidationException("测试扩展拒绝保存", "items", "EXTENSION_REJECTED")
        }
    }
}


@ZtxExtend("Purchase Order", priority = 40)
class PurchaseOrderApiFailureExtension : DocumentBehaviorExtension {
    @ZtxRoute(method = "POST", path = "/api/v1/test/purchase-orders/:id/reject")
    fun reject(context: ApiContext): Future<JsonObject> =
        Future.failedFuture(
            DocumentValidationException(
                "测试自定义 API 返回业务校验错误",
                "items",
                "API_BUSINESS_REJECTED",
            ),
        )
}
