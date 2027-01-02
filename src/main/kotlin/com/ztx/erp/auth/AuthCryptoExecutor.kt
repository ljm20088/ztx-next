package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.WorkerExecutor
import java.util.concurrent.Semaphore

/**
 * PBKDF2 等认证 CPU 工作使用独立有界 WorkerExecutor。
 * 信号量同时限制正在执行和排队的任务数，避免高并发请求无限占用通用 Worker 队列。
 */
internal class AuthCryptoExecutor(
    vertx: Vertx,
    workerPoolSize: Int = DEFAULT_WORKER_POOL_SIZE,
    maxInFlight: Int = DEFAULT_MAX_IN_FLIGHT,
    executorName: String = DEFAULT_EXECUTOR_NAME,
) {
    private val capacity = Semaphore(maxInFlight)
    private val worker: WorkerExecutor

    init {
        require(workerPoolSize > 0) { "认证 Worker 线程数必须大于零" }
        require(maxInFlight >= workerPoolSize) { "认证任务上限不能小于 Worker 线程数" }
        require(executorName.isNotBlank()) { "认证 Worker 名称不能为空" }
        worker = vertx.createSharedWorkerExecutor(executorName, workerPoolSize)
    }

    fun <T> execute(block: () -> T): Future<T> {
        if (!capacity.tryAcquire()) {
            return Future.failedFuture(AuthCryptoCapacityException())
        }
        return try {
            worker.executeBlocking(block, false).onComplete { capacity.release() }
        } catch (failure: Throwable) {
            capacity.release()
            Future.failedFuture(failure)
        }
    }

    fun close(): Future<Void> = worker.close()

    private companion object {
        const val DEFAULT_EXECUTOR_NAME = "ztx-auth-crypto"
        const val DEFAULT_WORKER_POOL_SIZE = 4
        const val DEFAULT_MAX_IN_FLIGHT = 8
    }
}
