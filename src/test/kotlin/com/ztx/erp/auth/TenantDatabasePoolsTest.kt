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

class DatabasePoolRegistryTest {
    // 场景：验证容量达到上限时按最近最少使用顺序回收空闲池。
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

    // 场景：验证空闲池会自动回收但活动租约不会被淘汰。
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

    // 场景：验证所有池均有活动租约时拒绝创建超出上限的池。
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

    // 场景：验证同步操作失败时也会释放连接池租约。
    @Test
    fun `同步操作失败时也会释放连接池租约`() = withVertx { vertx ->
        // Given：只允许一个连接池，并记录操作失败时持有的池。
        val closedPools = mutableListOf<Pool>()
        val pools = newPools(vertx, maxPoolCount = 1) { closedPools += it }
        var failedPool: Pool? = null

        try {
            // When：租户池回调在返回 Future 前同步抛出异常。
            val failure = runCatching {
                await(
                    pools.withPool<Unit>("ztx_throwing") { pool ->
                        failedPool = pool
                        throw IllegalStateException("operation failed")
                    },
                )
            }.exceptionOrNull()

            // Then：异常向调用方传播，且失败操作的租约已经释放。
            assertTrue(failure is CompletionException)
            assertTrue(failure?.cause is IllegalStateException)

            // When：达到容量上限后申请另一个租户池。
            val replacement = await(pools.withPool("ztx_replacement") { Future.succeededFuture(it) })

            // Then：之前失败操作持有的池可被安全回收，新池保持可用。
            assertTrue(closedPools.contains(failedPool))
            assertFalse(closedPools.contains(replacement))
        } finally {
            await(pools.close())
        }
    }

    // 场景：验证连接池关闭可重复调用且拒绝新的租约。
    @Test
    fun `连接池关闭可重复调用且拒绝新的租约`() = withVertx { vertx ->
        // Given：创建一个连接池并先完成一次正常租约。
        val closedPools = mutableListOf<Pool>()
        val pools = newPools(vertx, maxPoolCount = 1) { closedPools += it }
        val pool = await(pools.withPool("ztx_close") { Future.succeededFuture(it) })

        // When：连续关闭连接池管理器两次。
        val firstClose = pools.close()
        val secondClose = pools.close()
        await(firstClose)

        // Then：关闭 Future 可复用，底层连接池只关闭一次。
        assertSame(firstClose, secondClose)
        assertEquals(1, closedPools.count { it == pool })

        // When：关闭完成后尝试获取新的租约。
        val failure = assertThrows(IllegalStateException::class.java) {
            pools.acquireLease("ztx_after_close")
        }

        // Then：管理器拒绝在关闭后创建新的租户连接池。
        assertTrue(failure.message.orEmpty().contains("已关闭"))
    }
    // 场景：验证注册表关闭会等待已经开始的淘汰池关闭完成。
    @Test
    fun `注册表关闭会等待已经开始的淘汰池关闭完成`() = withVertx { vertx ->
        // Given：容量为一的注册表中，第一个池的关闭 Future 被门闩暂时挂起。
        val evictionClose = Promise.promise<Void>()
        val closedPools = mutableListOf<Pool>()
        val registry = TenantDatabasePools(
            vertx = vertx,
            host = "localhost",
            port = 5432,
            username = "ztx",
            password = "test",
            maxPoolCount = 1,
            evictionIntervalMillis = 0,
            poolFactory = { name ->
                if (name == "ztx_evicted") {
                    fakePool({ closedPools += it }) { evictionClose.future() }
                } else {
                    fakePool { closedPools += it }
                }
            },
        )
        val evictedPool = await(registry.withPool("ztx_evicted") { Future.succeededFuture(it) })

        try {
            // When：创建第二个池触发淘汰，并立即关闭整个注册表。
            await(registry.withPool("ztx_replacement") { Future.succeededFuture(it) })
            var closeCompleted = false
            val closing = registry.close().onComplete { closeCompleted = true }

            // Then：注册表关闭必须等待已淘汰池的异步关闭完成。
            assertTrue(closedPools.contains(evictedPool))
            assertFalse(closeCompleted)

            // When：释放淘汰池的关闭门闩。
            evictionClose.complete()
            await(closing)

            // Then：所有池关闭操作完成后，注册表关闭 Future 才成功。
            assertTrue(closeCompleted)
        } finally {
            evictionClose.tryComplete()
            await(registry.close())
        }
    }
    // 场景：验证常驻平台池不参与动态池淘汰并由注册表统一关闭。
    @Test
    fun `常驻平台池不参与动态池淘汰并由注册表统一关闭`() = withVertx { vertx ->
        // Given：注册一个常驻平台池，并设置动态池容量为一。
        val closedPools = mutableListOf<Pool>()
        val registry = newPools(vertx, maxPoolCount = 1) { closedPools += it }
        val platformPool = fakePool { closedPools += it }
        registry.registerPermanent("platform:control", platformPool)

        try {
            // When：先后申请两个动态数据库池，触发动态池容量淘汰。
            val firstTenantPool = await(registry.withPool("ztx_first") { Future.succeededFuture(it) })
            val secondTenantPool = await(registry.withPool("ztx_second") { Future.succeededFuture(it) })

            // Then：只淘汰第一个动态池，平台常驻池保持打开。
            assertTrue(closedPools.contains(firstTenantPool))
            assertFalse(closedPools.contains(platformPool))
            assertFalse(closedPools.contains(secondTenantPool))

            // When：关闭统一连接池注册表。
            await(registry.close())

            // Then：常驻平台池和仍在注册表中的动态池均被关闭。
            assertTrue(closedPools.contains(platformPool))
            assertTrue(closedPools.contains(secondTenantPool))
        } finally {
            await(registry.close())
        }
    }

    // 场景：验证认证服务关闭时不关闭注入的共享连接池注册表。
    @Test
    fun `认证服务关闭时不关闭注入的共享连接池注册表`() = withVertx { vertx ->
        // Given：认证服务使用由应用统一管理的共享注册表。
        val registry = newPools(vertx, maxPoolCount = 1) { }
        var controlPoolClosed = false
        val controlDatabase = fakePool { controlPoolClosed = true }
        val sharedCryptoExecutor = AuthCryptoExecutor(vertx, executorName = "tenant-auth-shared-lifecycle-test")
        val service = TenantAuthService(
            vertx = vertx,
            controlDatabase = controlDatabase,
            host = "localhost",
            port = 5432,
            databaseUser = "ztx",
            databasePassword = "test",
            cryptoExecutor = sharedCryptoExecutor,
            poolRegistry = registry,
            runtimeFactory = { error("此测试不应创建 Document Runtime") },
        )

        try {
            // When：关闭认证服务，然后继续使用共享注册表。
            await(service.close())
            val sharedPool = await(registry.withPool("ztx_shared") { Future.succeededFuture(it) })

            // Then：服务关闭不会提前关闭应用共享注册表或控制面连接池。
            assertFalse(controlPoolClosed)
            assertTrue(await(sharedCryptoExecutor.execute { true }))
            assertSame(sharedPool, await(registry.withPool("ztx_shared") { Future.succeededFuture(it) }))
        } finally {
            await(registry.close())
            await(controlDatabase.close())
            await(sharedCryptoExecutor.close())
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

    private fun fakePool(onClose: (Pool) -> Unit): Pool =
        fakePool(onClose) { Future.succeededFuture<Void>() }

    private fun fakePool(onClose: (Pool) -> Unit, close: () -> Future<Void>): Pool {
        lateinit var pool: Pool
        pool = Proxy.newProxyInstance(
            Pool::class.java.classLoader,
            arrayOf(Pool::class.java),
        ) { proxy, method, arguments ->
            when (method.name) {
                "close" -> {
                    onClose(pool)
                    close()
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
