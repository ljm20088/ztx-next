package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import java.util.LinkedHashMap

/**
 * 管理应用内多个数据库的运行时连接池。
 * 常驻池由启动配置注册；动态池只接受调用方从可信注册表解析出的数据库标识。
 */
internal class DatabasePoolRegistry(
    private val vertx: Vertx,
    private val host: String,
    private val port: Int,
    private val username: String,
    private val password: String,
    private val maxPoolCount: Int = DEFAULT_MAX_POOL_COUNT,
    private val idleTimeoutNanos: Long = DEFAULT_IDLE_TIMEOUT_NANOS,
    private val evictionIntervalMillis: Long = DEFAULT_EVICTION_INTERVAL_MILLIS,
    private val nanoTime: () -> Long = System::nanoTime,
    poolFactory: ((String) -> Pool)? = null,
) {
    internal class PoolLease internal constructor(
        val pool: Pool,
        private val releaseAction: () -> Unit,
    ) {
        private var released = false

        @Synchronized
        fun release() {
            if (!released) {
                released = true
                releaseAction()
            }
        }
    }

    private data class PoolEntry(
        val pool: Pool,
        var lastAccessNanos: Long,
        var activeLeases: Int,
        val permanent: Boolean,
    )

    private val lock = Any()
    private val pools = LinkedHashMap<String, PoolEntry>(16, 0.75f, true)
    private val pendingEvictionClosures = mutableSetOf<Future<Void>>()
    private val createPool: (String) -> Pool = poolFactory ?: { name ->
        val options = PgConnectOptions()
            .setHost(host)
            .setPort(port)
            .setDatabase(name)
            .setUser(username)
            .setPassword(password)
        PgBuilder.pool()
            .with(PoolOptions().setMaxSize(5))
            .connectingTo(options)
            .using(vertx)
            .build()
    }
    private var closed = false
    private var evictionTimerId: Long? = null
    private var closeFuture: Future<Void>? = null

    init {
        require(maxPoolCount > 0) { "动态数据库连接池数量上限必须大于零" }
        require(idleTimeoutNanos > 0) { "数据库连接池空闲时长必须大于零" }
        require(evictionIntervalMillis >= 0) { "数据库连接池回收间隔不能小于零" }
        if (evictionIntervalMillis > 0) {
            evictionTimerId = vertx.setPeriodic(evictionIntervalMillis) { evictIdlePools() }
        }
    }

    /** 注册由应用配置确定、随应用生命周期常驻的数据库池。 */
    fun registerPermanent(key: String, pool: Pool) {
        require(key.isNotBlank()) { "数据库连接池标识不能为空" }
        synchronized(lock) {
            check(!closed) { "数据库连接池注册表已关闭" }
            require(key !in pools) { "数据库连接池标识已注册：$key" }
            pools[key] = PoolEntry(pool, nanoTime(), activeLeases = 0, permanent = true)
        }
    }

    fun acquireLease(key: String): PoolLease {
        require(key.isNotBlank()) { "数据库连接池标识不能为空" }
        val entry = acquire(key)
        return PoolLease(entry.pool) { release(entry) }
    }

    fun <T> withPool(key: String, action: (Pool) -> Future<T>): Future<T> {
        val lease = try {
            acquireLease(key)
        } catch (failure: Throwable) {
            return Future.failedFuture(failure)
        }
        val operation = try {
            action(lease.pool)
        } catch (failure: Throwable) {
            lease.release()
            return Future.failedFuture(failure)
        }
        return operation.onComplete { lease.release() }
    }

    /** 只回收空闲动态池；常驻池和持有租约的池不会被淘汰。 */
    internal fun evictIdlePools(nowNanos: Long = nanoTime()): Int {
        return synchronized(lock) {
            if (closed) return@synchronized 0
            val removed = mutableListOf<Pool>()
            val iterator = pools.entries.iterator()
            while (iterator.hasNext()) {
                val entry = iterator.next().value
                if (!entry.permanent &&
                    entry.activeLeases == 0 &&
                    nowNanos - entry.lastAccessNanos >= idleTimeoutNanos
                ) {
                    iterator.remove()
                    removed += entry.pool
                }
            }
            closeEvictedPools(removed)
            removed.size
        }
    }

    private fun acquire(key: String): PoolEntry =
        synchronized(lock) {
            check(!closed) { "数据库连接池注册表已关闭" }
            val now = nanoTime()
            val existing = pools[key]
            if (existing != null) {
                existing.lastAccessNanos = now
                existing.activeLeases += 1
                existing
            } else {
                val dynamicCount = pools.values.count { !it.permanent }
                val idle = if (dynamicCount >= maxPoolCount) {
                    pools.entries.firstOrNull { !it.value.permanent && it.value.activeLeases == 0 }
                        ?: throw TenantDatabasePoolLimitException()
                } else {
                    null
                }
                val createdPool = createPool(key)
                if (idle != null) {
                    pools.remove(idle.key)
                    closeEvictedPools(listOf(idle.value.pool))
                }
                val entry = PoolEntry(createdPool, now, activeLeases = 1, permanent = false)
                pools[key] = entry
                entry
            }
        }

    private fun release(entry: PoolEntry) {
        synchronized(lock) {
            if (entry.activeLeases > 0) entry.activeLeases -= 1
            entry.lastAccessNanos = nanoTime()
        }
    }

    /** 必须在 lock 内登记关闭 Future，避免应用 close 与淘汰关闭之间出现未跟踪窗口。 */
    private fun closeEvictedPools(evicted: List<Pool>) {
        evicted.forEach { pool ->
            val closing = try {
                pool.close()
            } catch (failure: Throwable) {
                Future.failedFuture<Void>(failure)
            }
            val tracked = closing.recover { failure ->
                System.getLogger(DatabasePoolRegistry::class.java.name).log(
                    System.Logger.Level.WARNING,
                    "Evicted database pool could not be closed",
                    failure,
                )
                Future.succeededFuture<Void>()
            }
            pendingEvictionClosures += tracked
            tracked.onComplete {
                synchronized(lock) { pendingEvictionClosures.remove(tracked) }
            }
        }
    }

    fun close(): Future<Void> =
        synchronized(lock) {
            closeFuture ?: run {
                closed = true
                evictionTimerId?.let { vertx.cancelTimer(it) }
                evictionTimerId = null
                val closing = pools.values.map { entry ->
                    try {
                        entry.pool.close()
                    } catch (failure: Throwable) {
                        Future.failedFuture<Void>(failure)
                    }
                } + pendingEvictionClosures.toList()
                pools.clear()
                Future.all(closing).mapEmpty<Void>().also { closeFuture = it }
            }
        }

    private companion object {
        const val DEFAULT_MAX_POOL_COUNT = 16
        const val DEFAULT_IDLE_TIMEOUT_NANOS = 30L * 60L * 1_000_000_000L
        const val DEFAULT_EVICTION_INTERVAL_MILLIS = 60_000L
    }
}

/** 兼容现有租户认证测试与调用点；运行时统一使用 DatabasePoolRegistry。 */
internal typealias TenantDatabasePools = DatabasePoolRegistry
