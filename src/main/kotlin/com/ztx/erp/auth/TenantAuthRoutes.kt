package com.ztx.erp.auth

import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.pgclient.data.Inet
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import io.vertx.sqlclient.SqlConnection
import io.vertx.sqlclient.Tuple
import java.net.InetAddress
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID
import java.util.LinkedHashMap

internal data class TenantLocation(
    val id: UUID,
    val code: String,
    val databaseName: String,
)

internal data class TenantUserIdentity(
    val tenantId: UUID,
    val tenantCode: String,
    val databaseName: String,
    val userId: UUID,
    val username: String,
    val role: String,
)

internal data class TenantRuntimeSession(
    val identity: TenantUserIdentity,
    val runtime: DocumentRuntime,
    val requestContext: RequestContext,
    val poolLease: TenantDatabasePools.PoolLease,
)

internal data class TenantLoginSession(
    val tenantId: UUID,
    val rawToken: String,
    val identity: TenantUserIdentity,
)

internal class TenantAuthenticationException : RuntimeException("企业编码、用户名或密码不正确")
internal class TenantSessionExpiredException : RuntimeException("企业登录已失效，请重新登录")
internal class TenantLoginLockedException : RuntimeException("登录尝试次数过多，请 15 分钟后重试")
internal class TenantDatabasePoolLimitException : RuntimeException("租户数据库连接池已达到并发上限，请稍后重试")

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

/**
 * 租户认证与数据库选择共用同一条可信链：
 * Cookie 中的稳定租户 ID -> 控制面 ACTIVE 注册表 -> 服务端数据库名 -> 租户库有效会话。
 * 只有该链全部验证通过，才会创建 Document Runtime 和 RequestContext。
 */
internal class TenantAuthService(
    private val vertx: Vertx,
    private val controlDatabase: Pool,
    host: String,
    port: Int,
    databaseUser: String,
    databasePassword: String,
    private val runtimeFactory: (Pool) -> DocumentRuntime,
) {
    private val pools = TenantDatabasePools(vertx, host, port, databaseUser, databasePassword)
    private val credentials = CredentialHasher()

    fun login(
        tenantCode: String,
        username: String,
        password: String,
        ip: String?,
        userAgent: String?,
    ): Future<TenantLoginSession> {
        val code = tenantCode.trim().lowercase()
        val normalizedUsername = username.trim()
        if (!validTenantCode(code) ||
            !normalizedUsername.matches(Regex("[A-Za-z0-9._-]{3,80}")) ||
            password.isEmpty()
        ) {
            return Future.failedFuture(TenantAuthenticationException())
        }
        return findTenant(code, activeOnly = true).compose<TenantLoginSession> { tenant: TenantLocation? ->
            if (tenant == null) return@compose Future.failedFuture<TenantLoginSession>(TenantAuthenticationException())
            val attemptKey = sha256Hex("${ip ?: "unknown"}|${code}|${normalizedUsername.lowercase()}")
            pools.withPool(tenant.databaseName) { database ->
                database.preparedQuery(
                    """
                    INSERT INTO iam.tenant_login_attempt (key_hash)
                    VALUES ($1)
                    ON CONFLICT (key_hash) DO NOTHING
                    """.trimIndent(),
                ).execute(Tuple.of(attemptKey)).compose {
                    database.preparedQuery(
                        "SELECT COALESCE(locked_until > clock_timestamp(), FALSE) AS locked FROM iam.tenant_login_attempt WHERE key_hash = $1",
                    ).execute(Tuple.of(attemptKey))
                }.compose { attempts ->
                    if (attempts.first().getBoolean("locked")) {
                        Future.failedFuture<TenantLoginSession>(TenantLoginLockedException())
                    } else {
                        database.preparedQuery(
                            """
                            SELECT id, username, password_hash, role
                            FROM iam.tenant_user
                            WHERE lower(username) = lower($1)
                              AND status = 'ACTIVE'
                              AND disabled_at IS NULL
                              AND EXISTS (
                                SELECT 1 FROM platform.tenant_info
                                WHERE id = $2
                              )
                            """.trimIndent(),
                        ).execute(Tuple.of(normalizedUsername, tenant.id)).compose { rows ->
                            val row = rows.firstOrNull()
                            val passwordHash = row?.getString("password_hash")
                            verifyPasswordAsync(password, passwordHash).compose { matches ->
                                if (!matches || row == null) {
                                    recordLoginFailure(database, attemptKey, row?.getUUID("id"), ip)
                                        .compose<TenantLoginSession> {
                                            Future.failedFuture<TenantLoginSession>(TenantAuthenticationException())
                                        }
                                } else {
                                    val identity = TenantUserIdentity(
                                        tenant.id,
                                        tenant.code,
                                        tenant.databaseName,
                                        row.getUUID("id"),
                                        row.getString("username"),
                                        row.getString("role"),
                                    )
                                    issueSession(database, identity, userAgent, ip, attemptKey, requireNotNull(passwordHash))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fun resolveSessionCookie(
        cookieHeader: String?,
        requestId: String = UUID.randomUUID().toString(),
    ): Future<TenantRuntimeSession?> {
        val cookieValue = readCookie(cookieHeader)
            ?: return Future.succeededFuture<TenantRuntimeSession?>(null)
        val separator = cookieValue.indexOf('.')
        if (separator <= 0 || separator == cookieValue.lastIndex) return Future.succeededFuture<TenantRuntimeSession?>(null)
        val locator = cookieValue.substring(0, separator)
        val rawToken = cookieValue.substring(separator + 1)
        if ((!isTenantId(locator) && !validTenantCode(locator)) || !rawToken.matches(Regex("[A-Za-z0-9_-]{40,64}"))) {
            return Future.succeededFuture<TenantRuntimeSession?>(null)
        }
        return findTenantBySessionLocator(locator, activeOnly = true).compose<TenantRuntimeSession?> { tenant: TenantLocation? ->
            if (tenant == null) return@compose Future.succeededFuture<TenantRuntimeSession?>(null)
            val poolLease = try {
                pools.acquireLease(tenant.databaseName)
            } catch (failure: Throwable) {
                return@compose Future.failedFuture<TenantRuntimeSession?>(failure)
            }
            poolLease.pool.preparedQuery(
                """
                SELECT tenant_user.id, tenant_user.username, tenant_user.role
                FROM iam.tenant_session AS tenant_session
                JOIN iam.tenant_user AS tenant_user ON tenant_user.id = tenant_session.user_id
                WHERE tenant_session.token_hash = $1
                  AND tenant_session.revoked_at IS NULL
                  AND tenant_session.expires_at > clock_timestamp()
                  AND tenant_user.status = 'ACTIVE'
                  AND tenant_user.disabled_at IS NULL
                  AND EXISTS (
                    SELECT 1 FROM platform.tenant_info
                    WHERE id = $2
                  )
                """.trimIndent(),
            ).execute(Tuple.of(sha256Hex(rawToken), tenant.id)).map<TenantRuntimeSession?> { rows ->
                val row = rows.firstOrNull()
                if (row == null) {
                    poolLease.release()
                    null
                } else {
                    val identity = TenantUserIdentity(
                        tenant.id,
                        tenant.code,
                        tenant.databaseName,
                        row.getUUID("id"),
                        row.getString("username"),
                        row.getString("role"),
                    )
                    TenantRuntimeSession(
                        identity,
                        runtimeFactory(poolLease.pool),
                        RequestContext(tenant.id, identity.userId, requestId),
                        poolLease,
                    )
                }
            }.onFailure { poolLease.release() }
        }
    }

    fun protect(router: Router, paths: Collection<String>) {
        paths.distinct().forEach { path ->
            router.route(path).handler { context ->
                if (context.request().method().name() == "OPTIONS") {
                    context.next()
                } else {
                    val requestId = context.get<String>("ztx.requestId") ?: UUID.randomUUID().toString()
                    context.put("ztx.requestId", requestId)
                    resolveSessionCookie(context.request().getHeader("cookie"), requestId)
                        .onSuccess { session ->
                            if (session == null) {
                                writeFailure(context, 401, "TENANT_AUTH_REQUIRED", "企业登录已失效，请重新登录")
                            } else {
                                context.response().endHandler { session.poolLease.release() }
                                context.put("ztx.requestId", requestId)
                                context.put("ztx.requestContext", session.requestContext)
                                context.put("ztx.documentRuntime", session.runtime)
                                context.put("ztx.tenantSession", session)
                                context.next()
                            }
                        }.onFailure { failure ->
                            writeFailure(
                                context,
                                503,
                                "TENANT_AUTH_UNAVAILABLE",
                                "企业认证服务暂不可用，请稍后重试",
                                failure,
                            )
                        }
                }
            }
        }
    }

    fun logout(cookieHeader: String?, ip: String?): Future<Void> {
        val cookieValue = readCookie(cookieHeader) ?: return Future.succeededFuture()
        val separator = cookieValue.indexOf('.')
        if (separator <= 0 || separator == cookieValue.lastIndex) return Future.succeededFuture()
        val locator = cookieValue.substring(0, separator)
        val rawToken = cookieValue.substring(separator + 1)
        if ((!isTenantId(locator) && !validTenantCode(locator)) || !rawToken.matches(Regex("[A-Za-z0-9_-]{40,64}"))) {
            return Future.succeededFuture()
        }
        return findTenantBySessionLocator(locator, activeOnly = false).compose<Void> { tenant: TenantLocation? ->
            if (tenant == null) return@compose Future.succeededFuture<Void>()
            pools.withPool(tenant.databaseName) { database ->
                database.withTransaction<Void> { connection ->
                    connection.preparedQuery(
                        """
                        UPDATE iam.tenant_session
                        SET revoked_at = clock_timestamp()
                        WHERE token_hash = $1 AND revoked_at IS NULL
                        RETURNING user_id
                        """.trimIndent(),
                    ).execute(Tuple.of(sha256Hex(rawToken))).compose { rows ->
                        val userId = rows.firstOrNull()?.getUUID("user_id")
                        if (userId == null) Future.succeededFuture<Void>()
                        else recordAudit(connection, userId, "LOGOUT", "SUCCESS", ip)
                    }
                }
            }
        }
    }

    fun changePassword(
        session: TenantRuntimeSession,
        oldPassword: String,
        newPassword: String,
        currentRawToken: String,
        ip: String?,
    ): Future<Void> {
        if (!validPassword(newPassword)) {
            return Future.failedFuture(IllegalArgumentException("新密码至少 8 位，且必须同时包含字母和数字"))
        }
        return pools.withPool(session.identity.databaseName) { database ->
            database.preparedQuery(
                "SELECT password_hash FROM iam.tenant_user WHERE id = $1 AND status = 'ACTIVE' AND disabled_at IS NULL",
            ).execute(Tuple.of(session.identity.userId)).compose { rows ->
                val currentHash = rows.firstOrNull()?.getString("password_hash")
                if (currentHash == null) {
                    Future.failedFuture<Void>(TenantAuthenticationException())
                } else {
                    verifyPasswordAsync(oldPassword, currentHash).compose { matches ->
                        if (!matches) {
                            Future.failedFuture<Void>(IllegalArgumentException("当前密码不正确"))
                        } else {
                            hashPasswordAsync(newPassword).compose { newHash ->
                                database.withTransaction<Void> { connection ->
                                    connection.preparedQuery(
                                        """
                                        SELECT id
                                        FROM iam.tenant_session
                                        WHERE user_id = $1
                                          AND token_hash = $2
                                          AND revoked_at IS NULL
                                          AND expires_at > clock_timestamp()
                                        FOR UPDATE
                                        """.trimIndent(),
                                    ).execute(Tuple.of(session.identity.userId, sha256Hex(currentRawToken))).compose { sessions ->
                                        if (sessions.firstOrNull() == null) {
                                            Future.failedFuture<Void>(TenantSessionExpiredException())
                                        } else {
                                            connection.preparedQuery(
                                                """
                                                UPDATE iam.tenant_user
                                                SET password_hash = $2, updated_at = clock_timestamp()
                                                WHERE id = $1 AND status = 'ACTIVE' AND disabled_at IS NULL AND password_hash = $3
                                                """.trimIndent(),
                                            ).execute(Tuple.of(session.identity.userId, newHash, currentHash)).compose { updated ->
                                                if (updated.rowCount() == 0) {
                                                    Future.failedFuture<Void>("账号密码已被其他请求更新，请重新登录")
                                                } else {
                                                    connection.preparedQuery(
                                                        """
                                                        UPDATE iam.tenant_session
                                                        SET revoked_at = clock_timestamp()
                                                        WHERE user_id = $1
                                                          AND token_hash <> $2
                                                          AND revoked_at IS NULL
                                                        """.trimIndent(),
                                                    ).execute(Tuple.of(session.identity.userId, sha256Hex(currentRawToken))).compose {
                                                        recordAudit(connection, session.identity.userId, "PASSWORD_CHANGED", "SUCCESS", ip)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fun close(): Future<Void> = pools.close()

    private fun isTenantId(value: String): Boolean =
        runCatching { UUID.fromString(value) }.isSuccess

    private fun findTenantBySessionLocator(locator: String, activeOnly: Boolean): Future<TenantLocation?> {
        val tenantId = runCatching { UUID.fromString(locator) }.getOrNull()
        return if (tenantId != null) findTenant(tenantId, activeOnly) else findTenant(locator, activeOnly)
    }

    private fun findTenant(tenantId: UUID, activeOnly: Boolean): Future<TenantLocation?> {
        val statusCondition = if (activeOnly) "AND status = 'ACTIVE'" else ""
        return controlDatabase.preparedQuery(
            """
            SELECT id, tenant_code AS code, database_name
            FROM platform.tenant
            WHERE id = $1 $statusCondition
            """.trimIndent(),
        ).execute(Tuple.of(tenantId)).map { rows ->
            rows.firstOrNull()?.let { row ->
                val databaseName = row.getString("database_name")
                require(databaseName.matches(Regex("ztx_[a-z0-9_]{1,48}"))) {
                    "租户注册表中的数据库名称不合法"
                }
                TenantLocation(row.getUUID("id"), row.getString("code"), databaseName)
            }
        }
    }

    private fun findTenant(code: String, activeOnly: Boolean): Future<TenantLocation?> {
        val statusCondition = if (activeOnly) "AND status = 'ACTIVE'" else ""
        return controlDatabase.preparedQuery(
            """
            SELECT id, tenant_code AS code, database_name
            FROM platform.tenant
            WHERE tenant_code = $1 $statusCondition
            """.trimIndent(),
        ).execute(Tuple.of(code)).map { rows ->
            rows.firstOrNull()?.let { row ->
                val databaseName = row.getString("database_name")
                require(databaseName.matches(Regex("ztx_[a-z0-9_]{1,48}"))) {
                    "租户注册表中的数据库名称不合法"
                }
                TenantLocation(row.getUUID("id"), row.getString("code"), databaseName)
            }
        }
    }

    private fun issueSession(
        database: Pool,
        identity: TenantUserIdentity,
        userAgent: String?,
        ip: String?,
        attemptKey: String,
        expectedPasswordHash: String,
    ): Future<TenantLoginSession> {
        val token = credentials.issueSessionToken().rawToken
        val tokenHash = sha256Hex(token)
        return database.withTransaction<TenantLoginSession> { connection ->
            connection.preparedQuery(
                """
                SELECT COALESCE(locked_until > clock_timestamp(), FALSE) AS locked
                FROM iam.tenant_login_attempt
                WHERE key_hash = $1
                FOR UPDATE
                """.trimIndent(),
            ).execute(Tuple.of(attemptKey)).compose { attempts ->
                if (attempts.first().getBoolean("locked")) {
                    Future.failedFuture<TenantLoginSession>(TenantLoginLockedException())
                } else {
                    connection.preparedQuery(
                        """
                        UPDATE iam.tenant_login_attempt
                        SET failed_count = 0, window_started_at = clock_timestamp(),
                            locked_until = NULL, updated_at = clock_timestamp()
                        WHERE key_hash = $1
                        """.trimIndent(),
                    ).execute(Tuple.of(attemptKey)).compose {
                        connection.preparedQuery(
                            """
                            UPDATE iam.tenant_user
                            SET last_login_at = clock_timestamp()
                            WHERE id = $1 AND status = 'ACTIVE' AND disabled_at IS NULL
                              AND password_hash = $2
                            """.trimIndent(),
                        ).execute(Tuple.of(identity.userId, expectedPasswordHash))
                    }.compose { updated ->
                        if (updated.rowCount() == 0) {
                            Future.failedFuture<TenantLoginSession>(TenantAuthenticationException())
                        } else {
                            connection.preparedQuery(
                                """
                                INSERT INTO iam.tenant_session
                                    (id, user_id, token_hash, expires_at, user_agent, ip_address)
                                VALUES ($1, $2, $3, clock_timestamp() + INTERVAL '8 hours', $4, $5::inet)
                                """.trimIndent(),
                            ).execute(
                                Tuple.of(
                                    UUID.randomUUID(),
                                    identity.userId,
                                    tokenHash,
                                    userAgent?.take(512),
                                    postgresInet(ip),
                                ),
                            ).compose {
                                recordAudit(connection, identity.userId, "LOGIN", "SUCCESS", ip)
                            }.map {
                                TenantLoginSession(identity.tenantId, token, identity)
                            }
                        }
                    }
                }
            }
        }
    }

    private fun recordLoginFailure(
        database: Pool,
        keyHash: String,
        userId: UUID?,
        ip: String?,
    ): Future<Void> =
        database.withTransaction<Void> { connection ->
            connection.preparedQuery(
                """
                INSERT INTO iam.tenant_login_attempt (key_hash, failed_count)
                VALUES ($1, 1)
                ON CONFLICT (key_hash) DO UPDATE SET
                    failed_count = CASE
                        WHEN iam.tenant_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                        THEN 1 ELSE iam.tenant_login_attempt.failed_count + 1 END,
                    window_started_at = CASE
                        WHEN iam.tenant_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                        THEN clock_timestamp() ELSE iam.tenant_login_attempt.window_started_at END,
                    locked_until = CASE
                        WHEN (CASE
                            WHEN iam.tenant_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                            THEN 1 ELSE iam.tenant_login_attempt.failed_count + 1 END) >= 5
                        THEN clock_timestamp() + INTERVAL '15 minutes' ELSE NULL END,
                    updated_at = clock_timestamp()
                """.trimIndent(),
            ).execute(Tuple.of(keyHash)).compose {
                recordAudit(connection, userId, "LOGIN", "FAILURE", ip)
            }
        }

    private fun recordAudit(
        connection: SqlConnection,
        userId: UUID?,
        event: String,
        outcome: String,
        ip: String?,
    ): Future<Void> =
        connection.preparedQuery(
            """
            INSERT INTO audit.tenant_security_event
                (id, user_id, event_type, outcome, source_ip)
            VALUES ($1, $2, $3, $4, $5::inet)
            """.trimIndent(),
        ).execute(Tuple.of(UUID.randomUUID(), userId, event, outcome, postgresInet(ip))).mapEmpty()

    private fun verifyPasswordAsync(password: String, encodedHash: String?): Future<Boolean> {
        val chars = password.toCharArray()
        val supplier: () -> Boolean = try {
            {
                try {
                    credentials.verifyPassword(chars, encodedHash)
                } finally {
                    chars.fill('\u0000')
                }
            }
        } catch (failure: Throwable) {
            chars.fill('\u0000')
            return Future.failedFuture(failure)
        }
        return vertx.executeBlocking(supplier, false)
    }

    private fun hashPasswordAsync(password: String): Future<String> {
        val chars = password.toCharArray()
        val supplier: () -> String = {
            try {
                credentials.hashPassword(chars)
            } finally {
                chars.fill('\u0000')
            }
        }
        return vertx.executeBlocking(supplier, false)
    }

    private fun postgresInet(value: String?): Inet? =
        value?.let { Inet().setAddress(InetAddress.getByName(it)) }

    private fun readCookie(header: String?): String? =
        header?.split(';')?.firstNotNullOfOrNull { part ->
            val separator = part.indexOf('=')
            if (separator <= 0 || part.substring(0, separator).trim() != SESSION_COOKIE) null
            else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
        }

    private fun validTenantCode(code: String): Boolean =
        code.matches(Regex("[a-z][a-z0-9_-]{1,39}"))

    private fun validPassword(value: String): Boolean =
        value.length >= 8 && value.any(Char::isLetter) && value.any(Char::isDigit)

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun writeFailure(
        context: RoutingContext,
        status: Int,
        code: String,
        message: String,
        failure: Throwable? = null,
    ) {
        com.ztx.erp.runtime.writeApiError(context, status, code, message, failure = failure)
    }

    companion object {
        const val SESSION_COOKIE = "ztx_tenant_session"
    }
}

internal class TenantAuthRoutes(
    private val service: TenantAuthService,
    private val initializeTenantAdmin: (String, String, String, String) -> Future<Void>,
    private val secureCookies: Boolean,
) {
    fun register(router: Router) {
        router.post("/api/v1/tenant/auth/login").handler(::login)
        router.post("/api/v1/tenant/auth/setup").handler(::setup)
        router.post("/api/v1/tenant/auth/logout").handler(::logout)
        router.get("/api/v1/tenant/auth/me").handler(::me)
        router.post("/api/v1/tenant/auth/password").handler(::changePassword)
    }

    private fun login(context: RoutingContext) {
        val body = context.body().asJsonObject() ?: JsonObject()
        service.login(
            body.getString("tenantCode", ""),
            body.getString("username", ""),
            body.getString("password", ""),
            sourceIp(context),
            context.request().getHeader("user-agent"),
        ).onSuccess { session ->
            context.response()
                .putHeader("set-cookie", sessionCookie(session.tenantId, session.rawToken))
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(identityJson(session.identity).encode())
        }.onFailure { failure ->
            val status = when (failure) {
                is TenantLoginLockedException -> 429
                is TenantAuthenticationException -> 401
                is IllegalArgumentException -> 400
                else -> 503
            }
            fail(context, failure, status)
        }
    }

    private fun setup(context: RoutingContext) {
        val body = context.body().asJsonObject() ?: JsonObject()
        val code = body.getString("tenantCode", "")
        val token = body.getString("token", "")
        val username = body.getString("username", "")
        val password = body.getString("password", "")
        initializeTenantAdmin(code, token, username, password)
            .compose {
                service.login(code, username, password, sourceIp(context), context.request().getHeader("user-agent"))
            }.onSuccess { session ->
                context.response()
                    .setStatusCode(201)
                    .putHeader("set-cookie", sessionCookie(session.tenantId, session.rawToken))
                    .putHeader("cache-control", "no-store")
                    .putHeader("content-type", "application/json")
                    .end(identityJson(session.identity).encode())
            }.onFailure { failure ->
                val status = when (failure) {
                    is TenantLoginLockedException -> 429
                    is TenantAuthenticationException -> 401
                    is TenantDatabasePoolLimitException -> 503
                    is IllegalArgumentException -> 400
                    else -> 409
                }
                fail(context, failure, status)
            }
    }

    private fun logout(context: RoutingContext) {
        service.logout(context.request().getHeader("cookie"), sourceIp(context)).onSuccess {
            context.response()
                .putHeader("set-cookie", clearSessionCookie())
                .setStatusCode(204)
                .end()
        }.onFailure { fail(context, it, 503) }
    }

    private fun me(context: RoutingContext) = withSession(context) { session ->
        context.response()
            .putHeader("cache-control", "no-store")
            .putHeader("content-type", "application/json")
            .end(identityJson(session.identity).encode())
    }

    private fun changePassword(context: RoutingContext) = withSession(context) { session ->
        val body = context.body().asJsonObject() ?: JsonObject()
        val cookieValue = sessionCookieValue(context)
        val token = cookieValue?.substringAfter('.', "").orEmpty()
        if (token.isBlank()) {
            fail(context, TenantAuthenticationException(), 401)
            return@withSession
        }
        service.changePassword(
            session,
            body.getString("oldPassword", ""),
            body.getString("newPassword", ""),
            token,
            sourceIp(context),
        ).onSuccess {
            context.response().setStatusCode(204).end()
        }.onFailure { failure ->
            fail(context, failure, when (failure) {
                is TenantSessionExpiredException -> 401
                is IllegalArgumentException -> 400
                is TenantDatabasePoolLimitException -> 503
                else -> 409
            })
        }
    }

    private fun withSession(context: RoutingContext, action: (TenantRuntimeSession) -> Unit) {
        val cookie = context.request().getHeader("cookie")
        service.resolveSessionCookie(cookie).onSuccess { session ->
            if (session == null) {
                fail(context, TenantAuthenticationException(), 401)
            } else {
                context.response().endHandler { session.poolLease.release() }
                action(session)
            }
        }.onFailure { fail(context, it, 503) }
    }

    private fun sessionCookieValue(context: RoutingContext): String? =
        context.request().getHeader("cookie")
            ?.split(';')
            ?.firstNotNullOfOrNull { part ->
                val separator = part.indexOf('=')
                if (separator <= 0 || part.substring(0, separator).trim() != TenantAuthService.SESSION_COOKIE) null
                else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
            }

    private fun sessionCookie(tenantId: UUID, token: String): String =
        "${TenantAuthService.SESSION_COOKIE}=$tenantId.$token; Path=/api/v1; Max-Age=28800; HttpOnly; SameSite=Strict" +
            if (secureCookies) "; Secure" else ""

    private fun clearSessionCookie(): String =
        "${TenantAuthService.SESSION_COOKIE}=; Path=/api/v1; Max-Age=0; HttpOnly; SameSite=Strict" +
            if (secureCookies) "; Secure" else ""

    private fun sourceIp(context: RoutingContext): String? =
        context.request().remoteAddress()?.host()?.takeIf { it.matches(Regex("[0-9a-fA-F:.]+")) }

    private fun identityJson(identity: TenantUserIdentity): JsonObject =
        JsonObject()
            .put("tenantCode", identity.tenantCode)
            .put("tenantId", identity.tenantId.toString())
            .put("userId", identity.userId.toString())
            .put("username", identity.username)
            .put("role", identity.role)

    private fun fail(context: RoutingContext, failure: Throwable, status: Int) {
        if (context.response().ended()) return
        val code = when (status) {
            400 -> "TENANT_BAD_REQUEST"
            401 -> "TENANT_AUTH_REQUIRED"
            409 -> "TENANT_AUTH_CONFLICT"
            429 -> "TENANT_LOGIN_RATE_LIMITED"
            else -> "TENANT_AUTH_UNAVAILABLE"
        }
        val message = when (status) {
            400, 401, 409, 429 -> failure.message ?: "企业认证请求被拒绝"
            else -> "企业认证服务暂不可用，请稍后重试"
        }
        com.ztx.erp.runtime.writeApiError(
            context,
            status,
            code,
            message,
            failure = if (status >= 500) failure else null,
        )
    }
}
