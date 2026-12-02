package com.ztx.erp.extensions.quality

import com.ztx.erp.purchase.purchaseorder.PurchaseOrder
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.ZtxExtend
import com.ztx.erp.runtime.ZtxOverride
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
