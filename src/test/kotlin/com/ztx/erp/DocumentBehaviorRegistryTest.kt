package com.ztx.erp

import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.ZExtend
import com.ztx.erp.test.behaviorprobe.EarlyProbeExtension
import com.ztx.erp.test.behaviorprobe.InvalidRouteProbeExtension
import com.ztx.erp.test.behaviorprobe.InvalidReplacementProbe
import com.ztx.erp.test.behaviorprobe.LateProbeExtension
import com.ztx.erp.test.behaviorprobe.ReplacementBehaviorProbe
import com.ztx.erp.test.behaviorprobe.SecondReplacementBehaviorProbe
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DocumentBehaviorRegistryTest {
    @Test
    fun primaryBehaviorCanBeOverriddenAndExtensionsAreComposed() {
        val registry =
            DocumentBehaviorRegistry.discover(
                metadata("Behavior Probe"),
                additionalClasses = listOf(
                    ReplacementBehaviorProbe::class.java,
                    EarlyProbeExtension::class.java,
                    LateProbeExtension::class.java,
                ),
            )
        val context = DocumentContext(RequestContext.prototype())

        registry.validate("Behavior Probe", JsonObject(), context)
        registry.beforeSave("Behavior Probe", JsonObject(), context)

        assertTrue(context.attributes["replacementValidated"] == true)
        assertTrue(context.attributes["baseValidated"] == true)
        assertEquals(listOf("early", "late"), context.attributes["extensionOrder"])
        assertFalse(context.attributes.containsKey("ordinaryMethodCalled"))
    }

    @Test
    fun missingOptionalBehaviorDoesNotPreventRuntimeStartup() {
        val registry = DocumentBehaviorRegistry.discover(metadata("Plain Document", "plain_document", "custom"))

        registry.validate("Plain Document", JsonObject(), DocumentContext(RequestContext.prototype()))
    }

    @Test
    fun duplicateOverridesAreRejected() {
        assertThrows(IllegalArgumentException::class.java) {
            DocumentBehaviorRegistry.discover(
                metadata("Behavior Probe"),
                additionalClasses = listOf(
                    ReplacementBehaviorProbe::class.java,
                    SecondReplacementBehaviorProbe::class.java,
                ),
            )
        }
    }


    @Test
    fun overrideMustInheritTheDefaultBehaviorClass() {
        assertThrows(IllegalArgumentException::class.java) {
            DocumentBehaviorRegistry.discover(
                metadata("Behavior Probe"),
                additionalClasses = listOf(InvalidReplacementProbe::class.java),
            )
        }
    }

    @Test
    fun invalidCustomApiSignatureFailsDiscovery() {
        assertThrows(IllegalArgumentException::class.java) {
            DocumentBehaviorRegistry.discover(
                metadata("Invalid Route Probe", "invalid_route_probe"),
                additionalClasses = listOf(InvalidRouteProbeExtension::class.java),
            )
        }
    }


    @Test
    fun additionalBehaviorInstancesCanHandleGenericActions() {
        // Given：一个由 Runtime 注入的 DocType 行为实例。
        val behavior = ActionProbeExtension()
        val registry = DocumentBehaviorRegistry.discover(
            metadata("Behavior Probe"),
            additionalInstances = listOf(behavior),
        )

        // When：通过通用操作分发入口调用该行为。
        val result = registry.invokeAction(
            "Behavior Probe",
            "probe",
            ApiContext(RequestContext.prototype(), JsonObject(), emptyMap(), emptyMap()),
        )

        // Then：Runtime 将操作交给已注册的 DocType 行为并返回结果。
        assertEquals("probe", result.toCompletionStage().toCompletableFuture().join().getString("action"))
    }

    @ZExtend(doctype = "Behavior Probe")
    private class ActionProbeExtension : DocumentBehaviorExtension {
        override fun invokeAction(action: String, context: ApiContext): Future<JsonObject>? =
            if (action == "probe") Future.succeededFuture(JsonObject().put("action", action)) else null
    }

    private fun metadata(
        doctype: String,
        name: String = "behavior_probe",
        module: String = "test",
    ): MetadataRegistry =
        MetadataRegistry.from(
            JsonObject()
                .put("doctype", doctype)
                .put("name", name)
                .put("module", module)
                .put("table", "t." + name)
                .put("fields", JsonArray()),
        )
}
