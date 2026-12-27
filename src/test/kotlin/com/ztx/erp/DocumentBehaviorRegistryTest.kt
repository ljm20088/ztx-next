package com.ztx.erp

import com.ztx.erp.auth.PlatformTenant
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.test.behaviorprobe.EarlyProbeExtension
import com.ztx.erp.test.behaviorprobe.InvalidRouteProbeExtension
import com.ztx.erp.test.behaviorprobe.InvalidReplacementProbe
import com.ztx.erp.test.behaviorprobe.LateProbeExtension
import com.ztx.erp.test.behaviorprobe.ReplacementBehaviorProbe
import com.ztx.erp.test.behaviorprobe.SecondReplacementBehaviorProbe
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
    fun platformTenantActionsAreDiscoveredByThePlatformBehaviorRegistry() {
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.loadPlatformAll(),
            additionalClasses = listOf(PlatformTenant::class.java),
        )

        assertTrue(registry.routes.any { it.method == "GET" && it.path == "/api/v1/platform/tenants" })
        assertTrue(registry.routes.any { it.method == "POST" && it.path == "/api/v1/platform/tenants/:id/disable" })
        assertTrue(registry.routes.any { it.method == "POST" && it.path == "/api/v1/platform/tenants/:id/retry" })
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
