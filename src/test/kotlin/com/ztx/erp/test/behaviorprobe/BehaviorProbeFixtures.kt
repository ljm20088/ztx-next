package com.ztx.erp.test.behaviorprobe

import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehavior
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.ZtxExtend
import com.ztx.erp.runtime.ZtxOverride
import com.ztx.erp.runtime.ZtxRoute
import io.vertx.core.Future
import io.vertx.core.json.JsonObject

open class BehaviorProbe : DocumentBehavior {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["baseValidated"] = true
    }

    fun ordinaryHelper(context: DocumentContext) {
        context.attributes["ordinaryMethodCalled"] = true
    }
}

@ZtxOverride("Behavior Probe")
class ReplacementBehaviorProbe : BehaviorProbe() {
    override fun validate(document: JsonObject, context: DocumentContext) {
        context.attributes["replacementValidated"] = true
        super.validate(document, context)
    }
}

@ZtxOverride("Behavior Probe")
class SecondReplacementBehaviorProbe : BehaviorProbe()

@ZtxExtend("Behavior Probe", priority = 20)
class LateProbeExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "late"
    }
}

@ZtxExtend("Behavior Probe", priority = 10)
class EarlyProbeExtension : DocumentBehaviorExtension {
    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val order = context.attributes.getOrPut("extensionOrder") { mutableListOf<String>() } as MutableList<String>
        order += "early"
    }
}

@ZtxExtend("Invalid Route Probe")
class InvalidRouteProbeExtension : DocumentBehaviorExtension {
    @ZtxRoute(method = "POST", path = "/api/test/invalid")
    fun invalidRoute(value: String): Future<JsonObject> = Future.succeededFuture(JsonObject())
}

@ZtxOverride("Behavior Probe")
class InvalidReplacementProbe
