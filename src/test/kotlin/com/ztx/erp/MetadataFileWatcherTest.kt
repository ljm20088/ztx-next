package com.ztx.erp

import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.MetadataFileWatcher
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.MetadataRuntimeSnapshot
import com.ztx.erp.runtime.MetadataRuntimeSnapshots
import com.ztx.erp.runtime.loadFromDirectory
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files

class MetadataFileWatcherTest {
    private fun json(label: String): String =
        """{"doctype":"Sample","table":"test.sample","fields":[{"name":"title","label":"$label","type":"Text"}]}"""

    // 场景：开发模式文件变更发布新快照，非法 JSON 保留上一份快照。
    @Test
    fun devFileChangesPublishNewSnapshotsAndInvalidJsonKeepsThePreviousSnapshot() {
        // Given：创建一个临时 apps 目录，并加载初始 Metadata。
        val directory = Files.createTempDirectory("ztx-metadata-watch")
        val file = directory.resolve("sample.json")
        Files.writeString(file, json("旧标题"))
        val initial = MetadataRegistry.loadFromDirectory(directory)
        val behaviors = DocumentBehaviorRegistry.discover(initial)
        val snapshots = MetadataRuntimeSnapshots(MetadataRuntimeSnapshot(initial, null, behaviors))
        val watcher = MetadataFileWatcher(directory, snapshots) { updated, previous ->
            MetadataRuntimeSnapshot(updated, null, previous.behaviors)
        }

        try {
            // When：修改展示标签，首次轮询只记录候选指纹。
            Files.writeString(file, json("新标题"))
            assertFalse(watcher.pollNow())

            // When：第二次轮询确认文件内容稳定。
            val reloaded = watcher.pollNow()

            // Then：稳定的新定义已发布，Runtime Snapshot 版本递增。
            assertTrue(reloaded)
            assertEquals(2, snapshots.current().revision)
            assertEquals(
                "新标题",
                snapshots.current().metadata.raw("Sample").getJsonArray("fields").getJsonObject(0).getString("label"),
            )

            // When：写入不完整 JSON，连续两次观察到相同指纹。
            Files.writeString(file, "{")
            assertFalse(watcher.pollNow())
            val invalidReload = watcher.pollNow()

            // Then：错误被记录，上一份有效快照不被覆盖。
            assertFalse(invalidReload)
            assertNotNull(watcher.lastReloadError)
            assertEquals(2, snapshots.current().revision)
            assertEquals(
                "新标题",
                snapshots.current().metadata.raw("Sample").getJsonArray("fields").getJsonObject(0).getString("label"),
            )
        } finally {
            watcher.close()
            watcher.close()

            // Then：关闭后手动触发轮询也不会再发布快照。
            assertFalse(watcher.pollNow())
            assertEquals(2, snapshots.current().revision)
            Files.deleteIfExists(file)
            Files.deleteIfExists(directory)
        }
    }
}
