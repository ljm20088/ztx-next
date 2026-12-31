package com.ztx.erp.auth

import io.vertx.core.Vertx
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.UUID
import java.util.concurrent.CompletionException
import java.util.concurrent.CompletableFuture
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

    // 场景：PBKDF2 验证在认证 Worker 执行时，Vert.x Event Loop 仍可处理其他请求。
    @Test
    fun passwordVerificationRunsOffEventLoopWithoutBlockingTimers() {
        // Given：准备一个有效密码哈希、有界认证执行器和可控并发屏障。
        val vertx = Vertx.vertx()
        val executor = AuthCryptoExecutor(
            vertx,
            workerPoolSize = 1,
            maxInFlight = 1,
            executorName = "auth-crypto-event-loop-test-${UUID.randomUUID()}",
        )
        val hasher = CredentialHasher()
        val password = "Ztx-secure-2026".toCharArray()
        val encoded = hasher.hashPassword(password)
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val timerFired = CountDownLatch(1)
        val eventLoopThreadId = CompletableFuture<Long>()
        val result = CompletableFuture<Pair<Long, Boolean>>()

        try {
            // When：从 Event Loop 提交 PBKDF2 验证，并让 Worker 在验证前短暂等待。
            vertx.getOrCreateContext().runOnContext {
                eventLoopThreadId.complete(Thread.currentThread().id)
                val verification = executor.execute {
                    val workerThreadId = Thread.currentThread().id
                    started.countDown()
                    check(release.await(5, TimeUnit.SECONDS))
                    workerThreadId to hasher.verifyPassword(password, encoded)
                }
                vertx.setTimer(10) { timerFired.countDown() }
                verification.onComplete { completed ->
                    if (completed.succeeded()) result.complete(completed.result())
                    else result.completeExceptionally(completed.cause())
                }
            }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            assertTrue(timerFired.await(1, TimeUnit.SECONDS))

            // Then：计时器在密码计算期间仍可执行，密码校验确实运行于非 Event Loop 线程。
            release.countDown()
            val (workerThreadId, accepted) = result.get(5, TimeUnit.SECONDS)
            assertNotEquals(eventLoopThreadId.get(5, TimeUnit.SECONDS), workerThreadId)
            assertTrue(accepted)
        } finally {
            release.countDown()
            executor.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }
}
