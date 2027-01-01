package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import java.util.LinkedHashMap

/** 数据库连接目标只能来自控制面 ACTIVE 租户；池数量有上限，只有无活动租约的池可被回收。 */
internal class TenantDatabasePools(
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
    )

    private val lock = Any()
    private val pools = LinkedHashMap<String, PoolEntry>(16, 0.75f, true)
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
        require(maxPoolCount > 0) { "租户数据库连接池数量上限必须大于零" }
        require(idleTimeoutNanos > 0) { "租户数据库连接池空闲时长必须大于零" }
        require(evictionIntervalMillis >= 0) { "租户数据库连接池回收间隔不能小于零" }
        if (evictionIntervalMillis > 0) {
            evictionTimerId = vertx.setPeriodic(evictionIntervalMillis) { evictIdlePools() }
        }
    }

    fun acquireLease(databaseName: String): PoolLease {
        require(databaseName.matches(Regex("ztx_[a-z0-9_]{1,48}"))) {
            "租户注册表中的数据库名称不合法"
        }
        val (entry, evicted) = acquire(databaseName)
        closeEvictedPools(evicted)
        return PoolLease(entry.pool) { release(entry) }
    }

    fun <T> withPool(databaseName: String, action: (Pool) -> Future<T>): Future<T> {
        val lease = try {
            acquireLease(databaseName)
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

    /** 供周期任务与测试调用；活动租约中的池不会被回收。 */
    internal fun evictIdlePools(nowNanos: Long = nanoTime()): Int {
        val evicted = synchronized(lock) {
            if (closed) return@synchronized emptyList()
            val removed = mutableListOf<Pool>()
            val iterator = pools.entries.iterator()
            while (iterator.hasNext()) {
                val entry = iterator.next().value
                if (entry.activeLeases == 0 && nowNanos - entry.lastAccessNanos >= idleTimeoutNanos) {
                    iterator.remove()
                    removed += entry.pool
                }
            }
            removed
        }
        closeEvictedPools(evicted)
        return evicted.size
    }

    private fun acquire(databaseName: String): Pair<PoolEntry, List<Pool>> =
        synchronized(lock) {
            check(!closed) { "租户数据库连接池已关闭" }
            val now = nanoTime()
            val existing = pools[databaseName]
            if (existing != null) {
                existing.lastAccessNanos = now
                existing.activeLeases += 1
                existing to emptyList()
            } else {
                val idle = if (pools.size >= maxPoolCount) {
                    pools.entries.firstOrNull { it.value.activeLeases == 0 }
                        ?: throw TenantDatabasePoolLimitException()
                } else {
                    null
                }
                val createdPool = createPool(databaseName)
                val evicted = if (idle == null) {
                    emptyList()
                } else {
                    pools.remove(idle.key)
                    listOf(idle.value.pool)
                }
                val entry = PoolEntry(createdPool, now, activeLeases = 1)
                pools[databaseName] = entry
                entry to evicted
            }
        }

    private fun release(entry: PoolEntry) {
        synchronized(lock) {
            if (entry.activeLeases > 0) entry.activeLeases -= 1
            entry.lastAccessNanos = nanoTime()
        }
    }

    private fun closeEvictedPools(evicted: List<Pool>) {
        evicted.forEach { pool ->
            try {
                pool.close().onFailure { failure ->
                    System.getLogger(TenantDatabasePools::class.java.name).log(
                        System.Logger.Level.WARNING,
                        "Evicted tenant database pool could not be closed",
                        failure,
                    )
                }
            } catch (failure: Throwable) {
                System.getLogger(TenantDatabasePools::class.java.name).log(
                    System.Logger.Level.WARNING,
                    "Evicted tenant database pool could not be closed",
                    failure,
                )
            }
        }
    }

    fun close(): Future<Void> =
        synchronized(lock) {
            closeFuture ?: run {
                closed = true
                evictionTimerId?.let { vertx.cancelTimer(it) }
                evictionTimerId = null
                Future.all(pools.values.map { it.pool.close() }).mapEmpty<Void>().also {
                    pools.clear()
                    closeFuture = it
                }
            }
        }

    private companion object {
        const val DEFAULT_MAX_POOL_COUNT = 16
        const val DEFAULT_IDLE_TIMEOUT_NANOS = 30L * 60L * 1_000_000_000L
        const val DEFAULT_EVICTION_INTERVAL_MILLIS = 60_000L
    }
}
