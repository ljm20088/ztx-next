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

    private var observedFingerprint = fingerprint()
    private var candidateFingerprint: String? = null
    private var candidateObservations = 0
    private var started = false
    private var closed = false

    @Volatile
    var lastReloadError: String? = null
        private set

    init {
        require(pollIntervalMillis >= 200) { "Metadata 轮询间隔不能小于 200ms" }
    }

    @Synchronized
    fun start(): MetadataFileWatcher {
        check(!closed) { "MetadataFileWatcher 已关闭" }
        if (!started) {
            started = true
            scheduler.scheduleWithFixedDelay(
                { runCatching { pollNow() }.onFailure(::recordFailure) },
                pollIntervalMillis,
                pollIntervalMillis,
                TimeUnit.MILLISECONDS,
            )
        }
        return this
    }

    /**
     * 返回 true 表示本次检测成功发布了新快照；供测试确定性触发轮询。
     * 新指纹需连续两次轮询保持一致，避免多文件保存期间发布中间态。
     */
    @Synchronized
    internal fun pollNow(): Boolean {
        if (closed) return false
        return try {
            val nextFingerprint = fingerprint()
            if (nextFingerprint == observedFingerprint) {
                candidateFingerprint = null
                candidateObservations = 0
                return false
            }
            if (candidateFingerprint == nextFingerprint) {
                candidateObservations += 1
            } else {
                candidateFingerprint = nextFingerprint
                candidateObservations = 1
                return false
            }
            if (candidateObservations < REQUIRED_STABLE_OBSERVATIONS) return false

            // 标记已处理，避免无效 Metadata 在每次轮询中重复加载；文件再次变化会重新检测。
            observedFingerprint = nextFingerprint
            candidateFingerprint = null
            candidateObservations = 0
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
            val relative = root.relativize(file).toString().replace('\\\\', '/')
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

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        scheduler.shutdownNow()
    }

    private companion object {
        const val REQUIRED_STABLE_OBSERVATIONS = 2
    }
}
