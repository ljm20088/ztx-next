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
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicInteger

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

    // 场景：稳定指纹的快照构建暂时失败后，后续轮询能够重试并成功发布。
    @Test
    fun stableMetadataFingerprintCanRetryAfterSnapshotBuildFailure() {
        // Given：准备一次性失败的快照构建器和初始有效快照。
        val directory = Files.createTempDirectory("ztx-metadata-watch-retry")
        val file = directory.resolve("sample.json")
        Files.writeString(file, json("旧标题"))
        val initial = MetadataRegistry.loadFromDirectory(directory)
        val behaviors = DocumentBehaviorRegistry.discover(initial)
        val snapshots = MetadataRuntimeSnapshots(MetadataRuntimeSnapshot(initial, null, behaviors))
        val attempts = AtomicInteger()
        val watcher = MetadataFileWatcher(directory, snapshots) { updated, previous ->
            if (attempts.incrementAndGet() == 1) {
                throw IllegalStateException("临时构建失败")
            }
            MetadataRuntimeSnapshot(updated, null, previous.behaviors)
        }

        try {
            // When：首次轮询记录变更候选。
            Files.writeString(file, json("新标题"))
            assertFalse(watcher.pollNow())

            // When：稳定指纹的首次构建失败。
            assertFalse(watcher.pollNow())

            // Then：失败不会发布快照，并保留错误信息。
            assertEquals(1, snapshots.current().revision)
            assertNotNull(watcher.lastReloadError)

            // When：不改变文件内容，再次轮询相同稳定指纹。
            val retried = watcher.pollNow()

            // Then：重试成功发布新快照并清除错误状态。
            assertTrue(retried)
            assertEquals(2, snapshots.current().revision)
            assertNull(watcher.lastReloadError)
            assertEquals(2, attempts.get())
        } finally {
            watcher.close()
            Files.deleteIfExists(file)
            Files.deleteIfExists(directory)
        }
    }


    // 场景：多文件保存过程中指纹再次变化时，稳定窗口重新计数后才发布完整快照。
    @Test
    fun metadataChangesAcrossMultipleFilesResetTheStabilityWindow() {
        // Given：准备包含两个 DocType 的初始 Metadata。
        val directory = Files.createTempDirectory("ztx-metadata-watch-multi")
        val firstFile = directory.resolve("first.json")
        val secondFile = directory.resolve("second.json")
        Files.writeString(firstFile, json("旧标题一"))
        Files.writeString(
            secondFile,
            """{"doctype":"Second","table":"test.second","fields":[{"name":"title","label":"旧标题二","type":"Text"}]}""",
        )
        val initial = MetadataRegistry.loadFromDirectory(directory)
        val behaviors = DocumentBehaviorRegistry.discover(initial)
        val snapshots = MetadataRuntimeSnapshots(MetadataRuntimeSnapshot(initial, null, behaviors))
        val watcher = MetadataFileWatcher(directory, snapshots) { updated, previous ->
            MetadataRuntimeSnapshot(updated, null, previous.behaviors)
        }

        try {
            // When：第一个文件变化，开始稳定观察窗口。
            Files.writeString(firstFile, json("新标题一"))
            assertFalse(watcher.pollNow())

            // When：稳定窗口内第二个文件也发生变化。
            Files.writeString(
                secondFile,
                """{"doctype":"Second","table":"test.second","fields":[{"name":"title","label":"新标题二","type":"Text"}]}""",
            )
            assertFalse(watcher.pollNow())

            // When：两个文件内容保持不变，再次轮询确认完整指纹稳定。
            val published = watcher.pollNow()

            // Then：仅发布包含两个文件最新内容的完整快照。
            assertTrue(published)
            assertEquals(2, snapshots.current().revision)
            assertEquals("新标题一", snapshots.current().metadata.raw("Sample").getJsonArray("fields").getJsonObject(0).getString("label"))
            assertEquals("新标题二", snapshots.current().metadata.raw("Second").getJsonArray("fields").getJsonObject(0).getString("label"))
        } finally {
            watcher.close()
            Files.deleteIfExists(firstFile)
            Files.deleteIfExists(secondFile)
            Files.deleteIfExists(directory)
        }
    }

}
