package com.ztx.erp

import io.vertx.core.Future
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertNull
import io.vertx.core.Promise
import org.junit.jupiter.api.Test
import java.util.concurrent.CompletionException

class MainLifecycleTest {
    // 场景：资源关闭失败时仍按依赖顺序尝试释放所有应用资源。
    @Test
    fun `单项资源关闭失败时仍会释放其余资源并汇总错误`() {
        // Given：Metadata Watcher 同步关闭失败，租户连接池异步关闭失败。
        val calls = mutableListOf<String>()
        val watcherFailure = IllegalStateException("watcher close failed")
        val tenantPoolFailure = IllegalStateException("tenant pool close failed")

        // When：按应用关闭顺序执行全部资源关闭操作。
        val result = closeApplicationResources(
            closeMetadataWatcher = {
                calls += "metadata-watcher"
                throw watcherFailure
            },
            closeHttpServer = {
                calls += "http-server"
                Future.succeededFuture<Void>()
            },
            closeTenantPools = {
                calls += "tenant-pools"
                Future.failedFuture<Void>(tenantPoolFailure)
            },
            closePlatformPool = {
                calls += "platform-pool"
                Future.succeededFuture<Void>()
            },
            closeVertx = {
                calls += "vertx"
                Future.succeededFuture<Void>()
            },
        )

        // Then：所有关闭步骤均被尝试，首个错误返回，后续错误作为 suppressed failure 保留。
        val failure = org.junit.jupiter.api.Assertions.assertThrows(CompletionException::class.java) {
            result.toCompletionStage().toCompletableFuture().join()
        }
        assertSame(watcherFailure, failure.cause)
        assertEquals(listOf("metadata-watcher", "http-server", "tenant-pools", "platform-pool", "vertx"), calls)
        assertEquals(listOf(tenantPoolFailure), watcherFailure.suppressed.toList())
    }

    // 场景：所有资源关闭成功时返回成功 Future，且保持资源依赖顺序。
    @Test
    fun `所有资源关闭成功时按依赖顺序完成`() {
        // Given：每个资源的关闭操作均成功。
        val calls = mutableListOf<String>()

        // When：关闭应用全部资源。
        val result = closeApplicationResources(
            closeMetadataWatcher = { calls += "metadata-watcher" },
            closeHttpServer = { calls += "http-server"; Future.succeededFuture<Void>() },
            closeTenantPools = { calls += "tenant-pools"; Future.succeededFuture<Void>() },
            closePlatformPool = { calls += "platform-pool"; Future.succeededFuture<Void>() },
            closeVertx = { calls += "vertx"; Future.succeededFuture<Void>() },
        )

        // Then：关闭 Future 成功完成，且顺序满足资源依赖关系。
        result.toCompletionStage().toCompletableFuture().join()
        assertEquals(listOf("metadata-watcher", "http-server", "tenant-pools", "platform-pool", "vertx"), calls)
    }

    // 场景：HTTP 监听失败后，资源清理尚未完成时不能提前退出进程。
    @Test
    fun `监听失败时应等待资源清理完成再退出`() {
        // Given：资源清理 Future 尚未完成，退出动作记录退出码。
        val cleanup = Promise.promise<Void>()
        var exitCode: Int? = null

        // When：处理 HTTP 监听失败。
        handleServerListenFailure(
            failure = IllegalStateException("port already in use"),
            closeResources = { cleanup.future() },
            exitProcess = { exitCode = it },
        )

        // Then：清理完成前不退出，清理完成后以失败状态退出。
        assertNull(exitCode)
        cleanup.complete()
        assertEquals(1, exitCode)
    }

    // 场景：资源清理失败时仍必须以非零状态退出，避免启动失败后进程悬挂。
    @Test
    fun `监听失败且资源清理失败时仍应退出`() {
        // Given：资源清理 Future 异步失败。
        val cleanupFailure = IllegalStateException("pool close failed")
        var exitCode: Int? = null

        // When：处理 HTTP 监听失败。
        handleServerListenFailure(
            failure = IllegalStateException("port already in use"),
            closeResources = { Future.failedFuture<Void>(cleanupFailure) },
            exitProcess = { exitCode = it },
        )

        // Then：清理失败不会阻止进程以非零状态退出。
        assertEquals(1, exitCode)
    }

    // 场景：启动失败后的清理函数同步抛错时仍必须退出。
    @Test
    fun `启动失败清理同步抛错时仍应退出`() {
        // Given：清理函数在返回 Future 前同步抛错。
        val cleanupFailure = IllegalStateException("cleanup could not start")
        var exitCode: Int? = null

        // When：处理 HTTP 监听失败。
        handleServerListenFailure(
            failure = IllegalStateException("port already in use"),
            closeResources = { throw cleanupFailure },
            exitProcess = { exitCode = it },
        )

        // Then：同步清理异常被转换为失败 Future，进程仍以非零状态退出。
        assertEquals(1, exitCode)
    }
}
