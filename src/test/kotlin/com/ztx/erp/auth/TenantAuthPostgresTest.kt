package com.ztx.erp.auth

import com.ztx.erp.createRuntimeSnapshot
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.sql.DriverManager
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

@Testcontainers
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TenantAuthPostgresTest {
    private val tenantId = UUID.fromString("d2f3e56a-0b8e-4d7a-9f2d-2dbbde9e01a1")
    private val ownerAdminId = UUID.fromString("c6f9b43b-5d3d-45c7-bfe0-2d4df4d4a101")
    private val tenantUserId = UUID.fromString("4d29c86d-6e84-4e6e-bd2e-6f51b1de01a1")
    private val tenantDatabaseName = "ztx_51aabbc8"
    private val tenantCode = "auth_race_test"
    private val username = "tenant.auth.admin"
    private val oldPassword = "Tenant-Auth-Old-Password-2026"
    private val newPassword = "Tenant-Auth-New-Password-2026"
    private val sourceIp = "192.0.2.94"

    private lateinit var vertx: Vertx
    private lateinit var controlDatabase: Pool
    private lateinit var service: TenantAuthService
    private lateinit var tenantJdbcUrl: String
    private lateinit var metadata: MetadataRegistry

    companion object {
        @Container
        @JvmField
        val postgres = createPostgresContainer()

        private fun createPostgresContainer(): PostgreSQLContainer {
            val container = PostgreSQLContainer("postgres:18.6")
            container.withDatabaseName("ztx_tenant_auth_control_test")
            container.withUsername("ztx")
            container.withPassword("ztx_local_dev_only")
            return container
        }
    }

    @BeforeAll
    fun initializeTenant() {
        val controlJdbcUrl = postgres.jdbcUrl
        val platformMigration =
            Flyway
                .configure()
                .dataSource(controlJdbcUrl, postgres.username, postgres.password)
                .locations("classpath:db/platform-migration")
                .schemas("platform", "iam", "audit")
                .defaultSchema("platform")
                .load()
        platformMigration.migrate()

        tenantJdbcUrl = tenantJdbcUrl(tenantDatabaseName)
        DriverManager.getConnection(controlJdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE DATABASE \"$tenantDatabaseName\"")
            }
        }
        val tenantMigration =
            Flyway
                .configure()
                .dataSource(tenantJdbcUrl, postgres.username, postgres.password)
                .locations("classpath:db/migration")
                .schemas("platform", "pur", "md", "mfg")
                .defaultSchema("platform")
                .load()
        tenantMigration.migrate()

        vertx = Vertx.vertx()
        val connectOptions =
            PgConnectOptions()
                .setHost(postgres.host)
                .setPort(postgres.getMappedPort(5432))
                .setDatabase(postgres.databaseName)
                .setUser(postgres.username)
                .setPassword(postgres.password)
        val poolBuilder =
            PgBuilder
                .pool()
                .with(PoolOptions().setMaxSize(8))
                .connectingTo(connectOptions)
        controlDatabase =
            poolBuilder
                .using(vertx)
                .build()

        metadata = MetadataRegistry.loadAll()
        val passwordHasher = CredentialHasher()
        DriverManager.getConnection(controlJdbcUrl, postgres.username, postgres.password).use { connection ->
            val insertAdmin =
                connection.prepareStatement(
                    "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES (?, ?, ?)",
                )
            insertAdmin.use { statement ->
                statement.setObject(1, ownerAdminId)
                statement.setString(2, "tenant-auth-test-owner")
                statement.setString(3, "test-owner-password-hash")
                statement.executeUpdate()
            }
            val insertTenantSql =
                """
                    INSERT INTO platform.tenant (
                        id, tenant_code, tenant_name, status, database_name, created_by, modified_by
                    ) VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)
                """.trimIndent()
            val insertTenant = connection.prepareStatement(insertTenantSql)
            insertTenant.use { statement ->
                statement.setObject(1, tenantId)
                statement.setString(2, tenantCode)
                statement.setString(3, "Tenant Auth Test")
                statement.setString(4, tenantDatabaseName)
                statement.setObject(5, ownerAdminId)
                statement.setObject(6, ownerAdminId)
                statement.executeUpdate()
            }
        }
        DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password).use { connection ->
            val insertTenantInfo =
                connection.prepareStatement(
                    "INSERT INTO platform.tenant_info (id, code, name) VALUES (?, ?, ?)",
                )
            insertTenantInfo.use { statement ->
                statement.setObject(1, tenantId)
                statement.setString(2, tenantCode)
                statement.setString(3, "Tenant Auth Test")
                statement.executeUpdate()
            }
            val insertTenantUser =
                connection.prepareStatement(
                    """
                    INSERT INTO iam.tenant_user (id, username, password_hash, role)
                    VALUES (?, ?, ?, 'TENANT_ADMIN')
                    """.trimIndent(),
                )
            insertTenantUser.use { statement ->
                statement.setObject(1, tenantUserId)
                statement.setString(2, username)
                statement.setString(3, passwordHasher.hashPassword(oldPassword.toCharArray()))
                statement.executeUpdate()
            }
        }

        service =
            TenantAuthService(
                vertx,
                controlDatabase,
                postgres.host,
                postgres.getMappedPort(5432),
                postgres.username,
                postgres.password,
            ) { pool ->
                checkNotNull(createRuntimeSnapshot(metadata, pool).documentRuntime)
            }
    }

    @AfterAll
    fun closeResources() {
        if (::service.isInitialized) await(service.close())
        if (::controlDatabase.isInitialized) await(controlDatabase.close())
        if (::vertx.isInitialized) await(vertx.close())
    }

    // 场景：租户会话被登出后，不得继续执行已通过入口认证的密码修改请求。
    @Test
    fun `已登出的租户会话不能继续修改密码`() {
        // Given：使用 ACTIVE 租户和有效企业管理员凭据签发会话。
        val login =
            await(
                service.login(
                    tenantCode,
                    username,
                    oldPassword,
                    sourceIp,
                    "tenant-auth-stale-session-test",
                ),
            )
        val cookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${login.rawToken}"
        val session =
            await(service.resolveSessionCookie(cookie))
                ?: error("登录成功后应能解析租户会话")

        try {
            // When：先撤销当前会话，并确认后续请求无法重新解析该会话。
            await(service.logout(cookie, sourceIp))
            assertEquals(null, await(service.resolveSessionCookie(cookie)))

            // When：使用已解析的旧会话对象尝试修改密码。
            val failure =
                runCatching {
                    await(
                        service.changePassword(
                            session,
                            oldPassword,
                            newPassword,
                            login.rawToken,
                            sourceIp,
                        ),
                    )
                }.exceptionOrNull()

            // Then：事务内会话锁校验拒绝请求，数据库中的旧密码仍然有效。
            assertTrue(
                generateSequence(failure) { it.cause }
                    .any { it is TenantSessionExpiredException },
            )
            val storedHash = readPasswordHash()
            val hasher = CredentialHasher()
            assertTrue(hasher.verifyPassword(oldPassword.toCharArray(), storedHash))
            assertFalse(hasher.verifyPassword(newPassword.toCharArray(), storedHash))

            // Then：失效会话不能认证，且没有写入密码修改成功审计。
            assertEquals(0L, countPasswordChangeAudits())
        } finally {
            session.poolLease.release()
        }
    }

    // 场景：不能把当前密码再次提交为新密码，也不能因此撤销其他会话。
    @Test
    fun `租户密码修改必须更换为不同密码`() {
        // Given：创建两个有效登录会话，其中一个用于提交相同的新密码。
        val ip = "192.0.2.95"
        val current =
            await(
                service.login(
                    tenantCode,
                    username,
                    oldPassword,
                    ip,
                    "tenant-password-policy-test",
                ),
            )
        val other =
            await(
                service.login(
                    tenantCode,
                    username,
                    oldPassword,
                    "192.0.2.96",
                    "tenant-password-policy-test",
                ),
            )
        val currentCookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${current.rawToken}"
        val currentSession =
            await(service.resolveSessionCookie(currentCookie))
                ?: error("登录成功后应能解析租户会话")

        try {
            // When：使用正确旧密码，但将同一密码作为新密码提交。
            val failure =
                runCatching {
                    await(
                        service.changePassword(
                            currentSession,
                            oldPassword,
                            oldPassword,
                            current.rawToken,
                            ip,
                        ),
                    )
                }.exceptionOrNull()
            val policyFailure =
                generateSequence(failure) { it.cause }
                    .firstOrNull { it is IllegalArgumentException }

            // Then：请求被拒绝，当前与其他会话仍有效，且不产生成功改密审计。
            assertEquals("新密码不能与当前密码相同", policyFailure?.message)
            val activeCurrentSession = await(service.resolveSessionCookie(currentCookie))
            assertTrue(activeCurrentSession != null)
            if (activeCurrentSession != null) {
                activeCurrentSession.poolLease.release()
            }
            val otherCookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${other.rawToken}"
            val activeOtherSession = await(service.resolveSessionCookie(otherCookie))
            assertTrue(activeOtherSession != null)
            if (activeOtherSession != null) {
                activeOtherSession.poolLease.release()
            }
            assertEquals(0L, countPasswordChangeAudits())
        } finally {
            currentSession.poolLease.release()
        }
    }

    // 场景：租户用户成功登录后，之前累计的失败次数必须清零。
    @Test
    fun `成功登录会重置此前累计的租户登录失败次数`() {
        // Given：创建独立租户管理员，并确定同一登录尝试键。
        val isolatedUsername = "tenant.reset." + UUID.randomUUID().toString().take(8)
        val userId = createTenantUser(isolatedUsername)
        val ip = "192.0.2.102"
        val attemptKey = sha256Hex(ip + "|" + tenantCode + "|" + isolatedUsername.lowercase())
        var cookie: String? = null

        try {
            // When：使用同一来源和账号连续提交四次错误密码。
            repeat(4) {
                val failure = runCatching {
                    await(service.login(tenantCode, isolatedUsername, "Tenant-Auth-Wrong-Password-2026", ip, "tenant-login-reset-test"))
                }.exceptionOrNull()
                assertTrue(
                    generateSequence(failure) { it.cause }
                        .any { it is TenantAuthenticationException },
                )
            }

            // Then：四次失败均已记录，账号尚未达到锁定阈值。
            assertEquals(4L, countLoginFailureAudits(userId))

            // When：使用正确密码登录同一租户账号。
            val successfulLogin = await(
                service.login(tenantCode, isolatedUsername, oldPassword, ip, "tenant-login-reset-test"),
            )
            cookie = TenantAuthService.SESSION_COOKIE + "=" + tenantId + "." + successfulLogin.rawToken

            // When：成功登录重置计数后，再提交一次错误密码。
            val nextFailure = runCatching {
                await(service.login(tenantCode, isolatedUsername, "Tenant-Auth-Wrong-Password-2026", ip, "tenant-login-reset-test"))
            }.exceptionOrNull()

            // Then：新的错误登录仍被认证拒绝，但计数从零重新累计为一且没有锁定。
            assertTrue(
                generateSequence(nextFailure) { it.cause }
                    .any { it is TenantAuthenticationException },
            )
            val attemptState = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password).use { connection ->
                connection.prepareStatement(
                    "SELECT failed_count, COALESCE(locked_until > clock_timestamp(), FALSE) AS locked FROM iam.tenant_login_attempt WHERE key_hash = ?",
                ).use { statement ->
                    statement.setString(1, attemptKey)
                    statement.executeQuery().use { rows ->
                        check(rows.next())
                        rows.getInt("failed_count") to rows.getBoolean("locked")
                    }
                }
            }
            assertEquals(1, attemptState.first)
            assertFalse(attemptState.second)
            assertEquals(5L, countLoginFailureAudits(userId))
        } finally {
            cookie?.let { await(service.logout(it, ip)) }
            deleteTestUser(userId, isolatedUsername, listOf(ip))
        }
    }
    // 场景：租户用户被停用后，既有会话和后续登录都必须立即失效。
    @Test
    fun `租户用户停用后既有会话和新登录均应失效`() {
        // Given：创建独立租户管理员并签发有效会话。
        val isolatedUsername = "tenant.disabled.${UUID.randomUUID().toString().take(8)}"
        val userId = createTenantUser(isolatedUsername)
        val ip = "192.0.2.100"

        try {
            val login =
                await(
                    service.login(
                        tenantCode,
                        isolatedUsername,
                        oldPassword,
                        ip,
                        "tenant-disabled-user-test",
                    ),
                )
            val cookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${login.rawToken}"
            val activeSession = await(service.resolveSessionCookie(cookie))
            assertTrue(activeSession != null)
            activeSession?.poolLease?.release()

            // When：直接将用户标记为停用，再分别校验旧会话和新登录。
            DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password).use { connection ->
                connection
                    .prepareStatement(
                        "UPDATE iam.tenant_user SET disabled_at = clock_timestamp() WHERE id = ?",
                    )
                    .use { statement ->
                        statement.setObject(1, userId)
                        assertEquals(1, statement.executeUpdate())
                    }
            }

            // Then：停用后旧 Cookie 不再解析，正确密码也无法重新签发会话。
            assertEquals(null, await(service.resolveSessionCookie(cookie)))
            val failure =
                runCatching {
                    await(
                        service.login(
                            tenantCode,
                            isolatedUsername,
                            oldPassword,
                            ip,
                            "tenant-disabled-user-login",
                        ),
                    )
                }.exceptionOrNull()
            assertTrue(
                generateSequence(failure) { it.cause }
                    .any { it is TenantAuthenticationException },
            )
        } finally {
            deleteTestUser(userId, isolatedUsername, listOf(ip))
        }
    }

    // 场景：租户停用后既有会话失效、新登录被拒绝，但仍允许登出清理会话。
    @Test
    fun `租户停用后既有会话和新登录均应失效`() {
        // Given：使用 ACTIVE 租户的有效管理员凭据签发会话。
        val ip = "192.0.2.101"
        val login = await(
            service.login(tenantCode, username, oldPassword, ip, "tenant-inactive-session-test"),
        )
        val cookie = TenantAuthService.SESSION_COOKIE + "=" + tenantId + "." + login.rawToken

        try {
            // When：将控制面租户状态切换为 INACTIVE。
            DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
                connection.prepareStatement(
                    "UPDATE platform.tenant SET status = 'INACTIVE' WHERE id = ? AND status = 'ACTIVE'",
                ).use { statement ->
                    statement.setObject(1, tenantId)
                    assertEquals(1, statement.executeUpdate())
                }
            }

            // Then：停用租户的既有会话不能再解析为运行时身份。
            assertEquals(null, await(service.resolveSessionCookie(cookie)))

            // When：租户保持停用时，使用正确凭据再次登录。
            val loginFailure = runCatching {
                await(service.login(tenantCode, username, oldPassword, ip, "tenant-inactive-login-test"))
            }.exceptionOrNull()

            // Then：新登录被拒绝，且不会因正确密码绕过控制面租户状态。
            assertTrue(
                generateSequence(loginFailure) { it.cause }
                    .any { it is TenantAuthenticationException },
            )

            // When：租户仍处于 INACTIVE 状态时，使用原 Cookie 执行登出。
            await(service.logout(cookie, ip))

            // Then：停用期间登出成功后，原会话保持失效。
            assertEquals(null, await(service.resolveSessionCookie(cookie)))
        } finally {
            // 清理：恢复租户状态，并确保测试创建的会话已撤销。
            DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
                connection.prepareStatement(
                    "UPDATE platform.tenant SET status = 'ACTIVE' WHERE id = ?",
                ).use { statement ->
                    statement.setObject(1, tenantId)
                    statement.executeUpdate()
                }
            }
            await(service.logout(cookie, ip))
        }
    }
    // 场景：同一租户账号的并发错误登录必须原子累计失败次数并触发锁定。
    @Test
    fun `租户并发错误登录达到阈值后必须锁定账号`() {
        // Given：为本用例创建独立租户管理员，并使用同一来源同时提交五次错误密码。
        val isolatedUsername = "tenant.lock.${UUID.randomUUID().toString().take(8)}"
        val userId = createTenantUser(isolatedUsername)
        val ip = "192.0.2.97"

        try {
            // When：并发提交五次错误凭据，等待所有请求完成。
            val attempts =
                (1..5).map {
                    service
                        .login(
                            tenantCode,
                            isolatedUsername,
                            "Tenant-Auth-Wrong-Password-2026",
                            ip,
                            "tenant-concurrent-lockout-test",
                        )
                        .toCompletionStage()
                        .toCompletableFuture()
                        .handle { _, failure -> failure == null }
                }
            CompletableFuture.allOf(*attempts.toTypedArray()).get(60, TimeUnit.SECONDS)

            // Then：五次请求全部失败，且随后使用正确密码仍被锁定策略拒绝。
            assertEquals(0, attempts.count { it.join() })
            val lockedFailure =
                runCatching {
                    await(service.login(tenantCode, isolatedUsername, oldPassword, ip, "tenant-lockout-check"))
                }.exceptionOrNull()
            assertTrue(
                generateSequence(lockedFailure) { it.cause }
                    .any { it is TenantLoginLockedException },
            )
            assertEquals(5L, countLoginFailureAudits(userId))
        } finally {
            deleteTestUser(userId, isolatedUsername, listOf(ip))
        }
    }

    // 场景：同一会话并发提交密码修改时，只能有一个请求更新密码并写入成功审计。
    @Test
    fun `租户并发修改密码仅允许一个请求成功`() {
        // Given：创建独立管理员、当前会话和另一台设备的会话。
        val isolatedUsername = "tenant.password.${UUID.randomUUID().toString().take(8)}"
        val userId = createTenantUser(isolatedUsername)
        val ip = "192.0.2.98"
        val otherIp = "192.0.2.99"
        val newPassword = "Tenant-Auth-Race-Password-2026"
        val leasedSessions = mutableListOf<TenantRuntimeSession>()

        try {
            val currentLogin =
                await(
                    service.login(
                        tenantCode,
                        isolatedUsername,
                        oldPassword,
                        ip,
                        "tenant-concurrent-password-test",
                    ),
                )
            val otherLogin =
                await(
                    service.login(
                        tenantCode,
                        isolatedUsername,
                        oldPassword,
                        otherIp,
                        "tenant-concurrent-password-test",
                    ),
                )
            val currentCookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${currentLogin.rawToken}"
            val firstSession =
                await(service.resolveSessionCookie(currentCookie))
                    ?: error("当前会话应能被解析")
            leasedSessions += firstSession
            val secondSession =
                await(service.resolveSessionCookie(currentCookie))
                    ?: error("并发请求应能独立取得当前会话租约")
            leasedSessions += secondSession

            // When：两个请求同时使用同一旧密码和同一当前会话提交密码修改。
            val outcomes =
                listOf(firstSession, secondSession).map { session ->
                    service
                        .changePassword(
                            session,
                            oldPassword,
                            newPassword,
                            currentLogin.rawToken,
                            ip,
                        )
                        .toCompletionStage()
                        .toCompletableFuture()
                        .handle { _, failure -> failure == null }
                }
            CompletableFuture.allOf(*outcomes.toTypedArray()).get(60, TimeUnit.SECONDS)

            // Then：只有一个请求成功，数据库只保存新密码并只记录一次成功审计。
            assertEquals(1, outcomes.count { it.join() })
            val storedHash = readPasswordHash(userId)
            assertTrue(CredentialHasher().verifyPassword(newPassword.toCharArray(), storedHash))
            assertEquals(1L, countPasswordChangeAudits(userId))

            // Then：成功修改保留当前会话，同时撤销另一台设备的会话。
            val activeCurrentSession = await(service.resolveSessionCookie(currentCookie))
            assertTrue(activeCurrentSession != null)
            activeCurrentSession?.poolLease?.release()
            val otherCookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${otherLogin.rawToken}"
            assertEquals(null, await(service.resolveSessionCookie(otherCookie)))
        } finally {
            leasedSessions.forEach { it.poolLease.release() }
            deleteTestUser(userId, isolatedUsername, listOf(ip, otherIp))
        }
    }

    // 场景：租户用户停用与登录并发发生时，停用完成后不得保留可认证会话。
    @Test
    fun `租户用户停用与并发登录完成后会话必须失效`() {
        // Given：创建独立租户管理员，并准备登录与停用操作。
        val isolatedUsername = "tenant.disable.race.${UUID.randomUUID().toString().take(8)}"
        val userId = createTenantUser(isolatedUsername)
        val ip = "192.0.2.103"

        try {
            // When：并发执行正确密码登录和数据库停用操作。
            val login = service
                .login(tenantCode, isolatedUsername, oldPassword, ip, "tenant-disable-race-test")
                .toCompletionStage()
                .toCompletableFuture()
                .handle { result, failure -> if (failure == null) result else null }
            val disable = CompletableFuture.runAsync {
                DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password).use { connection ->
                    connection.prepareStatement(
                        "UPDATE iam.tenant_user SET disabled_at = clock_timestamp() WHERE id = ?",
                    ).use { statement ->
                        statement.setObject(1, userId)
                        assertEquals(1, statement.executeUpdate())
                    }
                }
            }
            CompletableFuture.allOf(login, disable).get(60, TimeUnit.SECONDS)

            // Then：无论登录先后顺序，停用完成后都不能解析出有效会话。
            val issued = login.join()
            if (issued != null) {
                val cookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${issued.rawToken}"
                assertEquals(null, await(service.resolveSessionCookie(cookie)))
                await(service.logout(cookie, ip))
            }
            DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password).use { connection ->
                connection.prepareStatement(
                    "SELECT disabled_at IS NOT NULL FROM iam.tenant_user WHERE id = ?",
                ).use { statement ->
                    statement.setObject(1, userId)
                    statement.executeQuery().use { rows ->
                        assertTrue(rows.next())
                        assertTrue(rows.getBoolean(1))
                    }
                }
            }
        } finally {
            deleteTestUser(userId, isolatedUsername, listOf(ip))
        }
    }

    private fun createTenantUser(username: String): UUID {
        val userId = UUID.randomUUID()
        val passwordHash = CredentialHasher().hashPassword(oldPassword.toCharArray())
        DriverManager
            .getConnection(tenantJdbcUrl, postgres.username, postgres.password)
            .use { connection ->
                connection
                    .prepareStatement(
                        """
                        INSERT INTO iam.tenant_user (id, username, password_hash, role)
                        VALUES (?, ?, ?, 'TENANT_ADMIN')
                        """.trimIndent(),
                    )
                    .use { statement ->
                        statement.setObject(1, userId)
                        statement.setString(2, username)
                        statement.setString(3, passwordHash)
                        statement.executeUpdate()
                    }
            }
        return userId
    }

    private fun deleteTestUser(
        userId: UUID,
        username: String,
        sourceIps: List<String>,
    ) {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        connection.use { database ->
            database.autoCommit = false
            try {
                database
                    .prepareStatement("DELETE FROM audit.tenant_security_event WHERE user_id = ?")
                    .use { statement ->
                        statement.setObject(1, userId)
                        statement.executeUpdate()
                    }
                database
                    .prepareStatement(
                        "DELETE FROM audit.tenant_security_event WHERE source_ip = ?::inet AND user_id IS NULL",
                    )
                    .use { statement ->
                        sourceIps.forEach { ip ->
                            statement.setString(1, ip)
                            statement.addBatch()
                        }
                        statement.executeBatch()
                    }
                database
                    .prepareStatement("DELETE FROM iam.tenant_session WHERE user_id = ?")
                    .use { statement ->
                        statement.setObject(1, userId)
                        statement.executeUpdate()
                    }
                database
                    .prepareStatement("DELETE FROM iam.tenant_user WHERE id = ?")
                    .use { statement ->
                        statement.setObject(1, userId)
                        statement.executeUpdate()
                    }
                database
                    .prepareStatement("DELETE FROM iam.tenant_login_attempt WHERE key_hash = ?")
                    .use { statement ->
                        sourceIps.forEach { ip ->
                            statement.setString(1, sha256Hex("$ip|$tenantCode|${username.lowercase()}"))
                            statement.addBatch()
                        }
                        statement.executeBatch()
                    }
                database.commit()
            } catch (failure: Throwable) {
                database.rollback()
                throw failure
            }
        }
    }

    private fun readPasswordHash(userId: UUID): String {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement =
                database.prepareStatement(
                    "SELECT password_hash FROM iam.tenant_user WHERE id = ?",
                )
            statement.use { query ->
                query.setObject(1, userId)
                val rows = query.executeQuery()
                rows.use {
                    check(it.next())
                    it.getString(1)
                }
            }
        }
    }

    private fun countLoginFailureAudits(userId: UUID): Long {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement =
                database.prepareStatement(
                    """
                    SELECT count(*)
                    FROM audit.tenant_security_event
                    WHERE user_id = ? AND event_type = 'LOGIN' AND outcome = 'FAILURE'
                    """.trimIndent(),
                )
            statement.use { query ->
                query.setObject(1, userId)
                val rows = query.executeQuery()
                rows.use {
                    check(it.next())
                    it.getLong(1)
                }
            }
        }
    }

    private fun countPasswordChangeAudits(userId: UUID): Long {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement =
                database.prepareStatement(
                    """
                    SELECT count(*)
                    FROM audit.tenant_security_event
                    WHERE user_id = ? AND event_type = 'PASSWORD_CHANGED'
                      AND outcome = 'SUCCESS'
                    """.trimIndent(),
                )
            statement.use { query ->
                query.setObject(1, userId)
                val rows = query.executeQuery()
                rows.use {
                    check(it.next())
                    it.getLong(1)
                }
            }
        }
    }

    private fun sha256Hex(value: String): String =
        MessageDigest
            .getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun readPasswordHash(): String {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement =
                database.prepareStatement(
                    "SELECT password_hash FROM iam.tenant_user WHERE id = ?",
                )
            statement.use { query ->
                query.setObject(1, tenantUserId)
                val rows = query.executeQuery()
                rows.use {
                    check(it.next())
                    it.getString(1)
                }
            }
        }
    }

    private fun countPasswordChangeAudits(): Long {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement =
                database.prepareStatement(
                    """
                    SELECT count(*)
                    FROM audit.tenant_security_event
                    WHERE user_id = ? AND event_type = 'PASSWORD_CHANGED'
                      AND outcome = 'SUCCESS'
                    """.trimIndent(),
                )
            statement.use { query ->
                query.setObject(1, tenantUserId)
                val rows = query.executeQuery()
                rows.use {
                    check(it.next())
                    it.getLong(1)
                }
            }
        }
    }

    private fun tenantJdbcUrl(databaseName: String): String =
        "jdbc:postgresql://${postgres.host}:${postgres.getMappedPort(5432)}/$databaseName"

    private fun <T> await(future: Future<T>): T = future.toCompletionStage().toCompletableFuture().join()
}
