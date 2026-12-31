package com.ztx.erp.runtime

import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

private val logger = System.getLogger("com.ztx.erp.runtime.MetadataFileWatcher")

/**
 * 仅用于开发环境。按 JSON 内容指纹轮询，兼容 IDE 原子替换和多文件保存。
 * 本类只发布内存快照，不执行任何数据库 DDL。
 */
class MetadataFileWatcher(
    directory: Path,
    private val snapshots: MetadataRuntimeSnapshots,
    private val pollIntervalMillis: Long = 750,
    private val buildSnapshot: (MetadataRegistry, MetadataRuntimeSnapshot) -> MetadataRuntimeSnapshot,
) : AutoCloseable {
    private val root = directory.toAbsolutePath().normalize()
    private val scheduler: ScheduledExecutorService =
        Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "ztx-metadata-file-watcher").apply { isDaemon = true }
        }

    @Volatile
    private var observedFingerprint = fingerprint()

    @Volatile
    var lastReloadError: String? = null
        private set

    init {
        require(pollIntervalMillis >= 200) { "Metadata 轮询间隔不能小于 200ms" }
    }

    fun start(): MetadataFileWatcher {
        scheduler.scheduleWithFixedDelay(
            { runCatching { pollNow() }.onFailure(::recordFailure) },
            pollIntervalMillis,
            pollIntervalMillis,
            TimeUnit.MILLISECONDS,
        )
        return this
    }

    /**
     * 返回 true 表示本次检测成功发布了新快照；供测试确定性触发轮询。
     */
    internal fun pollNow(): Boolean {
        return try {
            val nextFingerprint = fingerprint()
            if (nextFingerprint == observedFingerprint) return false

            // 即使 JSON 无效也记录本次文件状态，避免每个轮询周期重复报同一错误。
            observedFingerprint = nextFingerprint
            val metadata = MetadataRegistry.loadFromDirectory(root)
            val previous = snapshots.current()
            val published = snapshots.publish(buildSnapshot(metadata, previous))
            lastReloadError = null
            logger.log(System.Logger.Level.INFO, "Metadata 热更新已发布 Runtime Snapshot v{0}", published.revision)
            true
        } catch (failure: Exception) {
            recordFailure(failure)
            false
        }
    }

    private fun fingerprint(): String {
        require(Files.isDirectory(root)) { "Metadata 目录不存在：$root" }
        val files = Files.walk(root).use { paths ->
            paths
                .filter { path -> Files.isRegularFile(path) && path.fileName.toString().endsWith(".json") }
                .sorted()
                .toList()
        }
        require(files.isNotEmpty()) { "Metadata 目录中没有 JSON 文件：$root" }

        val digest = MessageDigest.getInstance("SHA-256")
        files.forEach { file ->
            val relative = root.relativize(file).toString().replace('\\', '/')
            digest.update(relative.toByteArray(StandardCharsets.UTF_8))
            Files.newInputStream(file).use { input ->
                val buffer = ByteArray(8192)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            }
            digest.update(0.toByte())
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun recordFailure(failure: Throwable) {
        lastReloadError = failure.message ?: failure.javaClass.simpleName
        logger.log(System.Logger.Level.ERROR, "Metadata 热更新加载失败，继续使用旧快照", failure)
    }

    override fun close() {
        scheduler.shutdownNow()
    }
}
