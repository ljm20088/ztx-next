package com.ztx.erp

import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.FieldType
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.MetadataRuntimeSnapshot
import com.ztx.erp.runtime.MetadataRuntimeSnapshots
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class MetadataRuntimeSnapshotsTest {
    private fun metadata(label: String, type: String = "Text"): MetadataRegistry =
        MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Sample")
                .put("table", "test.sample")
                .put(
                    "fields",
                    JsonArray().add(
                        JsonObject()
                            .put("name", "title")
                            .put("label", label)
                            .put("type", type),
                    ),
                ),
        )

    // 场景：Metadata 展示属性变更应发布完整原子快照。
    @Test
    fun metadataPresentationChangesPublishAnAtomicSnapshot() {
        // Given：当前 Runtime 使用旧标签和一个稳定的 Kotlin 行为注册表。
        val original = metadata("旧标题")
        val behaviors = DocumentBehaviorRegistry.discover(original)
        val snapshots = MetadataRuntimeSnapshots(MetadataRuntimeSnapshot(original, null, behaviors))

        // When：新 Metadata 只修改字段标签，不改变数据库结构或 DocType 集合。
        val updated = metadata("新标题")
        val published = snapshots.publish(MetadataRuntimeSnapshot(updated, null, behaviors))

        // Then：快照版本递增，后续读取完整看到新定义。
        assertEquals(2, published.revision)
        assertEquals(2, snapshots.current().revision)
        assertEquals(
            "新标题",
            snapshots.current().metadata.raw("Sample").getJsonArray("fields").getJsonObject(0).getString("label"),
        )
        assertTrue(snapshots.current().metadata !== original)
    }

    // 场景：Schema 结构变更被拒绝时保留上一份有效快照。
    @Test
    fun schemaChangesAreRejectedAndPreviousSnapshotRemainsActive() {
        // Given：当前字段为 Text，新 JSON 将其改为 Decimal。
        val original = metadata("标题", "Text")
        val behaviors = DocumentBehaviorRegistry.discover(original)
        val snapshots = MetadataRuntimeSnapshots(MetadataRuntimeSnapshot(original, null, behaviors))

        // When：尝试发布结构不兼容的新 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            snapshots.publish(MetadataRuntimeSnapshot(metadata("标题", "Decimal"), null, behaviors))
        }

        // Then：发布被拒绝，仍使用原快照及其版本。
        assertTrue(failure.message!!.contains("Schema Plan"))
        assertEquals(1, snapshots.current().revision)
        assertEquals(FieldType.TEXT, snapshots.current().metadata.get("Sample").field("title")!!.type)
        assertEquals(
            "Text",
            snapshots.current().metadata.raw("Sample").getJsonArray("fields").getJsonObject(0).getString("type"),
        )
    }
}
