package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Promise
import io.vertx.core.Vertx
import io.vertx.sqlclient.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy
import java.util.concurrent.CompletionException

class TenantDatabasePoolsTest {
    @Test
    fun `容量达到上限时按最近最少使用顺序回收空闲池`() = withVertx { vertx ->
        // Given：创建最多容纳两个租户池的管理器，并记录池关闭情况。
        var now = 0L
        val closedPools = mutableListOf<Pool>()
        val pools = newPools(vertx, maxPoolCount = 2, nanoTime = { now }) { closedPools += it }

        try {
            val first = await(pools.withPool("ztx_first") { Future.succeededFuture(it) })
            val second = await(pools.withPool("ztx_second") { Future.succeededFuture(it) })
            await(pools.withPool("ztx_first") { Future.succeededFuture(Unit) })

            // When：创建第三个租户池，触发容量上限回收。
            val third = await(pools.withPool("ztx_third") { Future.succeededFuture(it) })

            // Then：最近未使用的第二个池被关闭，最近使用的第一个池保持复用。
            assertTrue(closedPools.contains(second))
            assertFalse(closedPools.contains(first))
            val reusedFirst = await(pools.withPool("ztx_first") { Future.succeededFuture(it) })
            assertSame(first, reusedFirst)
            val recreatedSecond = await(pools.withPool("ztx_second") { Future.succeededFuture(it) })
            assertNotSame(second, recreatedSecond)
        } finally {
            await(pools.close())
        }
    }

    @Test
    fun `空闲池会自动回收但活动租约不会被淘汰`() = withVertx { vertx ->
        // Given：创建一个仍在执行操作的租户池和一个空闲租户池。
        var now = 0L
        val closedPools = mutableListOf<Pool>()
        val pools = newPools(vertx, maxPoolCount = 2, idleTimeoutNanos = 100, nanoTime = { now }) {
            closedPools += it
        }
        val operationGate = Promise.promise<Void>()
        var activePool: Pool? = null

        try {
            val activeOperation = pools.withPool("ztx_active") { pool ->
                activePool = pool
                operationGate.future().map { Unit }
            }
            val heldPool = requireNotNull(activePool)
            val idlePool = await(pools.withPool("ztx_idle") { Future.succeededFuture(it) })

            // When：时间超过空闲阈值并执行一次回收。
            now = 101
            val firstEvictionCount = pools.evictIdlePools()

            // Then：只回收空闲池，未结束租约中的池仍保持打开。
            assertEquals(1, firstEvictionCount)
            assertTrue(closedPools.contains(idlePool))
            assertFalse(closedPools.contains(heldPool))

            // When：活动数据库操作完成后再次执行空闲回收。
            operationGate.complete()
            await(activeOperation)
            now = 202
            val secondEvictionCount = pools.evictIdlePools()

            // Then：活动池在租约释放并进入空闲状态后才会被回收。
            assertEquals(1, secondEvictionCount)
            assertTrue(closedPools.contains(heldPool))
        } finally {
            operationGate.tryComplete()
            await(pools.close())
        }
    }

    @Test
    fun `所有池均有活动租约时拒绝创建超出上限的池`() = withVertx { vertx ->
        // Given：只允许一个连接池，并让该池保持活动租约。
        val closedPools = mutableListOf<Pool>()
        val pools = newPools(vertx, maxPoolCount = 1) { closedPools += it }
        val operationGate = Promise.promise<Void>()
        var activePool: Pool? = null

        try {
            val activeOperation = pools.withPool("ztx_active") { pool ->
                activePool = pool
                operationGate.future()
            }
            val heldPool = requireNotNull(activePool)

            // When：活动池尚未释放时请求另一个租户池。
            val rejected = pools.withPool("ztx_overflow") { Future.succeededFuture(Unit) }
            val failure = assertThrows(CompletionException::class.java) {
                await(rejected)
            }

            // Then：容量限制明确失败，且不会提前关闭正在使用的池。
            assertTrue(failure.cause is TenantDatabasePoolLimitException)
            assertFalse(closedPools.contains(heldPool))

            // When：释放活动租约后再次请求另一个租户池。
            operationGate.complete()
            await(activeOperation)
            val replacement = await(pools.withPool("ztx_overflow") { Future.succeededFuture(it) })

            // Then：旧池此时可以安全回收，新的租户池创建成功。
            assertTrue(closedPools.contains(heldPool))
            assertFalse(closedPools.contains(replacement))
        } finally {
            operationGate.tryComplete()
            await(pools.close())
        }
    }

    private fun newPools(
        vertx: Vertx,
        maxPoolCount: Int = 2,
        idleTimeoutNanos: Long = 100,
        nanoTime: () -> Long = { 0L },
        onClose: (Pool) -> Unit,
    ): TenantDatabasePools {
        val poolFactory: (String) -> Pool = {
            fakePool(onClose)
        }
        return TenantDatabasePools(
            vertx = vertx,
            host = "localhost",
            port = 5432,
            username = "ztx",
            password = "test",
            maxPoolCount = maxPoolCount,
            idleTimeoutNanos = idleTimeoutNanos,
            evictionIntervalMillis = 0,
            nanoTime = nanoTime,
            poolFactory = poolFactory,
        )
    }

    private fun fakePool(onClose: (Pool) -> Unit): Pool {
        lateinit var pool: Pool
        pool = Proxy.newProxyInstance(
            Pool::class.java.classLoader,
            arrayOf(Pool::class.java),
        ) { proxy, method, arguments ->
            when (method.name) {
                "close" -> {
                    onClose(pool)
                    Future.succeededFuture<Void>()
                }
                "toString" -> "FakeTenantPool"
                "hashCode" -> System.identityHashCode(proxy)
                "equals" -> proxy === arguments?.firstOrNull()
                else -> throw UnsupportedOperationException("Unexpected fake pool call: ${method.name}")
            }
        } as Pool
        return pool
    }

    private fun withVertx(action: (Vertx) -> Unit) {
        val vertx = Vertx.vertx()
        try {
            action(vertx)
        } finally {
            await(vertx.close())
        }
    }

    private fun <T> await(future: Future<T>): T =
        future.toCompletionStage().toCompletableFuture().join()
}
