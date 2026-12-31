package com.ztx.erp.auth

import io.vertx.core.Vertx
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.UUID
import java.util.concurrent.CompletionException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class AuthCryptoExecutorTest {
    // 场景：认证 CPU 任务超过有界容量时立即拒绝，任务结束后恢复可用容量。
    @Test
    fun rejectsOverflowAndReleasesCapacityAfterCompletion() {
        // Given：创建单线程、单在途容量的认证执行器，并阻塞首个任务。
        val vertx = Vertx.vertx()
        val executor = AuthCryptoExecutor(
            vertx,
            workerPoolSize = 1,
            maxInFlight = 1,
            executorName = "auth-crypto-test-${UUID.randomUUID()}",
        )
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)

        try {
            val first = executor.execute {
                started.countDown()
                check(release.await(5, TimeUnit.SECONDS))
                "first"
            }
            assertTrue(started.await(5, TimeUnit.SECONDS))

            // When：在容量仍被占用时提交第二个认证 CPU 任务。
            val failure = assertThrows(CompletionException::class.java) {
                executor.execute { "overflow" }
                    .toCompletionStage()
                    .toCompletableFuture()
                    .join()
            }

            // Then：超出容量的任务被明确拒绝，不进入无界排队。
            assertTrue(generateSequence<Throwable>(failure) { it.cause }.any { it is AuthCryptoCapacityException })

            // When：释放首个任务并再次提交任务。
            release.countDown()
            assertEquals("first", first.toCompletionStage().toCompletableFuture().join())

            // Then：首个任务完成后容量归还，后续任务可以正常执行。
            assertEquals(
                "next",
                executor.execute { "next" }.toCompletionStage().toCompletableFuture().join(),
            )
        } finally {
            release.countDown()
            executor.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }
}
