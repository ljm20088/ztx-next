package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.handler.BodyHandler
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import io.vertx.sqlclient.Tuple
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
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.Base64
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@Testcontainers
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PlatformAuthPostgresTest {
    private val encryptionKey = "ztx-platform-auth-postgres-test-key-2026"
    private val password = "Platform-Password-2026"
    private lateinit var vertx: Vertx
    private lateinit var database: Pool
    private lateinit var service: PlatformAuthService
    private lateinit var admin: PlatformAdmin

    companion object {
        private const val SECRET = "JBSWY3DPEHPK3PXP"

        @Container
        @JvmField
        val postgres = PostgreSQLContainer("postgres:18.6")
            .withDatabaseName("ztx_platform_auth_test")
            .withUsername("ztx")
            .withPassword("ztx_local_dev_only")
    }

    @BeforeAll
    fun initializePlatform() {
        Flyway.configure()
            .dataSource(postgres.jdbcUrl, postgres.username, postgres.password)
            .locations("classpath:db/platform-migration")
            .schemas("platform", "iam", "audit")
            .defaultSchema("platform")
            .load()
            .migrate()

        vertx = Vertx.vertx()
        database = PgBuilder.pool()
            .with(PoolOptions().setMaxSize(8))
            .connectingTo(
                PgConnectOptions()
                    .setHost(postgres.host)
                    .setPort(postgres.getMappedPort(5432))
                    .setDatabase(postgres.databaseName)
                    .setUser(postgres.username)
                    .setPassword(postgres.password),
            )
            .using(vertx)
            .build()
        service = PlatformAuthService(vertx, database, encryptionKey)
        admin = await(service.initialize("platform-admin", password, null, null)).admin

        // Given：先通过与生产一致的 AES-GCM 格式设置启用 MFA 的管理员密钥。
        val encryptedSecret = encryptSecret(SECRET, encryptionKey)

        // When：将密文写入平台管理员记录并启用 MFA。
        await(
            database.preparedQuery(
                "UPDATE iam.platform_admin SET mfa_secret_ciphertext = $2, mfa_enabled = TRUE WHERE id = $1",
            ).execute(Tuple.of(admin.id, encryptedSecret)),
        )
    }


    // 场景：平台管理员已初始化后，重复初始化必须返回稳定的冲突类型。
    @Test
    fun `平台管理员初始化只能成功一次`() {
        // Given：测试数据库中已经存在平台管理员。
        assertTrue(await(service.initializationStatus()))

        // When：再次尝试初始化平台管理员。
        val failure = runCatching {
            await(service.initialize("platform-admin-duplicate", password, null, null))
        }.exceptionOrNull()

        // Then：以明确的初始化冲突类型拒绝，而不是依赖异常文案判断。
        assertTrue(
            generateSequence(failure) { it.cause }
                .any { it is PlatformAlreadyInitializedException },
        )
    }

    @AfterAll
    fun closeResources() {
        if (::database.isInitialized) await(database.close())
        if (::vertx.isInitialized) await(vertx.close())
    }

    // 场景：并发登录使用同一动态验证码时只能有一个请求成功。
    @Test
    fun `并发登录只能消费一次相同动态验证码`() {
        // Given：同一管理员和来源 IP 同时提交相同时间窗口的有效验证码。
        val counter = Instant.now().epochSecond / 30 + 1
        val code = totpCode(SECRET, counter)
        val ip = "192.0.2.40"

        // When：并发发起两次认证，并分别收集是否签发会话。
        val outcomes = listOf(1, 2).map {
            service.login(admin.username, password, code, ip, "PlatformAuthPostgresTest")
                .toCompletionStage()
                .toCompletableFuture()
                .handle { _, failure -> failure == null }
        }
        CompletableFuture.allOf(*outcomes.toTypedArray()).get(60, TimeUnit.SECONDS)

        // Then：只有一个请求成功，数据库只消费一次计数器且只签发一个登录会话。
        assertEquals(1, outcomes.count { it.join() })
        val counterRow = await(
            database.preparedQuery(
                "SELECT mfa_last_counter FROM iam.platform_admin WHERE id = $1",
            ).execute(Tuple.of(admin.id)),
        ).first()
        assertEquals(counter, counterRow.getLong("mfa_last_counter"))

        val activeSessions = await(
            database.preparedQuery(
                "SELECT count(*) AS total FROM iam.platform_admin_session WHERE admin_id = $1 AND revoked_at IS NULL",
            ).execute(Tuple.of(admin.id)),
        ).first().getLong("total")
        assertEquals(2L, activeSessions)
    }

    // 场景：并发登录必须在密码校验前受原子额度预留约束。
    @Test
    fun `并发预留登录额度最多允许五个请求进入密码验证`() {
        // Given：为同一认证来源与账号建立独立尝试记录。
        val keyHash = sha256Hex("192.0.2.199|concurrent-reservation")
        await(AuthLoginAttempts.ensure(database, AuthLoginAttemptScope.PLATFORM, keyHash))

        try {
            // When：同时提交八个额度预留请求。
            val reservations = (1..8).map {
                AuthLoginAttempts.reserve(database, AuthLoginAttemptScope.PLATFORM, keyHash)
                    .toCompletionStage()
                    .toCompletableFuture()
            }
            CompletableFuture.allOf(*reservations.toTypedArray()).get(30, TimeUnit.SECONDS)

            // Then：只有五个请求获得唯一预留令牌。
            val tokens = reservations.mapNotNull { it.join() }
            assertEquals(5, tokens.size)
            val active = await(
                database.preparedQuery(
                    "SELECT count(*) AS total FROM iam.platform_login_reservation WHERE key_hash = $1",
                ).execute(Tuple.of(keyHash)),
            ).first().getLong("total")
            assertEquals(5L, active)

            // When：重复释放同一个令牌，并释放其他请求的令牌。
            await(AuthLoginAttempts.release(database, AuthLoginAttemptScope.PLATFORM, keyHash, tokens.first()))
            await(AuthLoginAttempts.release(database, AuthLoginAttemptScope.PLATFORM, keyHash, tokens.first()))
            tokens.drop(1).forEach { token ->
                await(AuthLoginAttempts.release(database, AuthLoginAttemptScope.PLATFORM, keyHash, token))
            }

            // Then：重复释放不会影响其他令牌，最终全部清理且可再次预留。
            val released = await(
                database.preparedQuery(
                    "SELECT count(*) AS total FROM iam.platform_login_reservation WHERE key_hash = $1",
                ).execute(Tuple.of(keyHash)),
            ).first().getLong("total")
            assertEquals(0L, released)
            val nextToken = requireNotNull(await(AuthLoginAttempts.reserve(database, AuthLoginAttemptScope.PLATFORM, keyHash)))
            await(AuthLoginAttempts.release(database, AuthLoginAttemptScope.PLATFORM, keyHash, nextToken))

            // When：模拟服务进程中断留下过期预留。
            val expiredToken = UUID.randomUUID()
            await(
                database.preparedQuery(
                    """
                    INSERT INTO iam.platform_login_reservation (reservation_id, key_hash, expires_at)
                    VALUES ($1, $2, clock_timestamp() - INTERVAL '1 second')
                    """.trimIndent(),
                ).execute(Tuple.of(expiredToken, keyHash)),
            )
            val recoveredToken = requireNotNull(await(AuthLoginAttempts.reserve(database, AuthLoginAttemptScope.PLATFORM, keyHash)))

            // Then：新请求自动回收过期令牌，不受已中断请求影响。
            val recoveredCount = await(
                database.preparedQuery(
                    "SELECT count(*) AS total FROM iam.platform_login_reservation WHERE key_hash = $1",
                ).execute(Tuple.of(keyHash)),
            ).first().getLong("total")
            assertEquals(1L, recoveredCount)
            await(AuthLoginAttempts.release(database, AuthLoginAttemptScope.PLATFORM, keyHash, recoveredToken))
        } finally {
            await(
                database.preparedQuery("DELETE FROM iam.platform_login_attempt WHERE key_hash = $1")
                    .execute(Tuple.of(keyHash)),
            )
        }
    }

    // 场景：并发错误密码必须原子累计失败次数并触发账号锁定。
    @Test
    fun `并发错误密码会原子累计失败次数并触发锁定`() {
        // Given：同一平台账号从同一来源并发提交五次错误密码。
        val ip = "192.0.2.41"
        val wrongPassword = "Incorrect-Password-2026"

        // When：并发执行登录失败请求。
        val outcomes = (1..5).map {
            service.login(admin.username, wrongPassword, null, ip, "PlatformAuthPostgresTest")
                .toCompletionStage()
                .toCompletableFuture()
                .handle { _, failure -> failure == null }
        }
        CompletableFuture.allOf(*outcomes.toTypedArray()).get(60, TimeUnit.SECONDS)

        // Then：五次失败均被拒绝，失败计数达到阈值并进入锁定期。
        assertTrue(outcomes.none { it.join() })
        val attemptKey = sha256Hex("$ip|${admin.username.lowercase()}")
        val attempt = await(
            database.preparedQuery(
                """
                SELECT failed_count, COALESCE(locked_until > clock_timestamp(), FALSE) AS locked
                FROM iam.platform_login_attempt WHERE key_hash = $1
                """.trimIndent(),
            ).execute(Tuple.of(attemptKey)),
        ).first()
        assertEquals(5, attempt.getInteger("failed_count"))
        assertTrue(attempt.getBoolean("locked"))

        // When：锁定期内再次提交正确密码和有效验证码。
        val code = totpCode(SECRET, Instant.now().epochSecond / 30 + 1)
        val lockedOutcome = service.login(admin.username, password, code, ip, "PlatformAuthPostgresTest")
            .toCompletionStage()
            .toCompletableFuture()
            .handle { _, failure ->
                generateSequence(failure) { it.cause }.any { it is PlatformLoginLockedException }
            }

        // Then：即使凭据正确，也必须在锁定期内以限流异常拒绝登录。
        assertTrue(lockedOutcome.get(10, TimeUnit.SECONDS))

        // Given：为本机来源建立锁定记录，并启动真实平台认证 HTTP 路由。
        val routeAttemptKey = sha256Hex("127.0.0.1|${admin.username.lowercase()}")
        await(
            database.preparedQuery(
                """
                INSERT INTO iam.platform_login_attempt (key_hash, failed_count, locked_until)
                VALUES ($1, 5, clock_timestamp() + INTERVAL '15 minutes')
                ON CONFLICT (key_hash) DO UPDATE SET
                    failed_count = 5,
                    locked_until = clock_timestamp() + INTERVAL '15 minutes'
                """.trimIndent(),
            ).execute(Tuple.of(routeAttemptKey)),
        )
        val router = Router.router(vertx)
        router.route().handler(BodyHandler.create())
        PlatformAuthRoutes(service, secureCookies = false).register(router)
        val server = await(vertx.createHttpServer().requestHandler(router).listen(0, "127.0.0.1"))

        try {
            // When：通过真实 HTTP 登录入口提交正确凭据。
            val connection = URL(
                "http://127.0.0.1:${server.actualPort()}/api/v1/platform/auth/login",
            ).openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.connectTimeout = 10_000
            connection.readTimeout = 10_000
            connection.doOutput = true
            connection.setRequestProperty("content-type", "application/json")
            try {
                connection.outputStream.use { output ->
                    output.write(
                        JsonObject()
                            .put("username", admin.username)
                            .put("password", password)
                            .put("totp", code)
                            .encode()
                            .toByteArray(StandardCharsets.UTF_8),
                    )
                }
                val responseStatus = connection.responseCode
                val responseBody = connection.errorStream
                    ?.bufferedReader(StandardCharsets.UTF_8)
                    ?.use { it.readText() }
                    .orEmpty()

                // Then：HTTP 层必须返回 429，并使用稳定的限流错误码。
                assertEquals(429, responseStatus)
                assertTrue(responseBody.contains("PLATFORM_LOGIN_RATE_LIMITED"))
            } finally {
                connection.disconnect()
            }
        } finally {
            await(server.close())
        }
    }

    // 场景：有效登录成功后应清零同来源的失败计数和锁定状态。
    @Test
    fun `成功登录会重置此前失败的登录计数`() {
        // Given：创建独立管理员，并预置同一账号与来源的四次失败记录。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "login-recovery-admin", false)
        val testPassword = "Login-Recovery-Password-2026"
        val ip = "192.0.2.91"
        val attemptKey = sha256Hex("$ip|${testAdmin.username.lowercase()}")
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(
                Tuple.of(
                    testAdmin.id,
                    testAdmin.username,
                    CredentialHasher().hashPassword(testPassword.toCharArray()),
                ),
            ),
        )
        await(
            database.preparedQuery(
                """
                INSERT INTO iam.platform_login_attempt (key_hash, failed_count, window_started_at)
                VALUES ($1, 4, clock_timestamp() - INTERVAL '1 minute')
                """.trimIndent(),
            ).execute(Tuple.of(attemptKey)),
        )

        try {
            // When：使用正确密码完成一次登录。
            val login = await(
                service.login(testAdmin.username, testPassword, null, ip, "login-recovery-test"),
            )

            // Then：登录成功，失败计数清零，锁定状态恢复为空。
            assertEquals(testAdmin.id, login.admin.id)
            val attempt = await(
                database.preparedQuery(
                    """
                    SELECT failed_count, locked_until IS NULL AS unlocked
                    FROM iam.platform_login_attempt
                    WHERE key_hash = $1
                    """.trimIndent(),
                ).execute(Tuple.of(attemptKey)),
            ).first()
            assertEquals(0, attempt.getInteger("failed_count"))
            assertTrue(attempt.getBoolean("unlocked"))
            val successAudits = await(
                database.preparedQuery(
                    """
                    SELECT count(*) AS total
                    FROM audit.platform_security_event
                    WHERE admin_id = $1 AND event_type = 'LOGIN'
                      AND outcome = 'SUCCESS' AND host(source_ip) = $2
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id, ip)),
            ).first().getLong("total")
            assertEquals(1L, successAudits)
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "DELETE FROM iam.platform_login_attempt WHERE key_hash = $1",
                ).execute(Tuple.of(attemptKey)),
            )
        }
    }

    // 场景：重复登出必须保持幂等，且只记录一次成功审计。
    @Test
    fun `重复登出只撤销会话并记录一次审计`() {
        // Given：创建独立管理员并取得一个有效平台会话。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "logout-idempotent-admin", false)
        val testPassword = "Logout-Idempotent-Password-2026"
        val ip = "192.0.2.92"
        val attemptKey = sha256Hex("$ip|${testAdmin.username.lowercase()}")
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(
                Tuple.of(
                    testAdmin.id,
                    testAdmin.username,
                    CredentialHasher().hashPassword(testPassword.toCharArray()),
                ),
            ),
        )

        try {
            val login = await(
                service.login(testAdmin.username, testPassword, null, ip, "logout-idempotent-test"),
            )

            // When：对同一会话连续执行两次登出。
            await(service.logout(login.sessionToken, ip))
            await(service.logout(login.sessionToken, ip))

            // Then：会话已撤销，重复登出不再产生第二条成功审计。
            assertEquals(null, await(service.authenticate(login.sessionToken)))
            val session = await(
                database.preparedQuery(
                    """
                    SELECT revoked_at IS NOT NULL AS revoked
                    FROM iam.platform_admin_session
                    WHERE admin_id = $1
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            ).first()
            assertTrue(session.getBoolean("revoked"))
            val logoutAudits = await(
                database.preparedQuery(
                    """
                    SELECT count(*) AS total
                    FROM audit.platform_security_event
                    WHERE admin_id = $1 AND event_type = 'LOGOUT'
                      AND outcome = 'SUCCESS' AND host(source_ip) = $2
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id, ip)),
            ).first().getLong("total")
            assertEquals(1L, logoutAudits)
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "DELETE FROM iam.platform_login_attempt WHERE key_hash = $1",
                ).execute(Tuple.of(attemptKey)),
            )
        }
    }

    // 场景：同一动态验证码成功消费后不得再次用于登录。
    @Test
    fun `同一动态验证码成功登录后不能再次使用`() {
        // Given：创建独立启用 MFA 的管理员，并生成当前时间窗口的验证码。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "totp-replay-admin", true)
        val passwordHash = CredentialHasher().hashPassword(password.toCharArray())
        await(
            database.preparedQuery(
                """
                INSERT INTO iam.platform_admin
                    (id, username, password_hash, mfa_secret_ciphertext, mfa_enabled)
                VALUES ($1, $2, $3, $4, TRUE)
                """.trimIndent(),
            ).execute(Tuple.of(testAdmin.id, testAdmin.username, passwordHash, encryptSecret(SECRET, encryptionKey))),
        )
        val code = totpCode(SECRET, Instant.now().epochSecond / 30)
        val ip = "192.0.2.61"

        try {
            // When：先使用验证码登录，再以相同来源和相同验证码重放登录请求。
            val first = runCatching {
                await(service.login(testAdmin.username, password, code, ip, "totp-replay-test"))
            }
            val replay = runCatching {
                await(service.login(testAdmin.username, password, code, ip, "totp-replay-test"))
            }

            // Then：首次登录成功，重放被拒绝，数据库只记录一个新会话。
            assertTrue(first.isSuccess)
            assertTrue(replay.isFailure)
            val sessions = await(
                database.preparedQuery(
                    "SELECT count(*) AS total FROM iam.platform_admin_session WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getLong("total")
            assertEquals(1L, sessions)

            // Then：审计记录必须区分首次成功登录和验证码重放失败。
            val auditEvents = mutableListOf<Triple<String, String, String>>()
            val auditRows = await(
                database.preparedQuery(
                    """
                    SELECT event_type, outcome, host(source_ip) AS source_ip
                    FROM audit.platform_security_event
                    WHERE admin_id = $1 AND host(source_ip) = $2
                    ORDER BY occurred_at, id
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id, ip)),
            )
            auditRows.forEach { row ->
                auditEvents += Triple(
                    row.getString("event_type"),
                    row.getString("outcome"),
                    row.getString("source_ip"),
                )
            }
            assertEquals(
                listOf(
                    Triple("LOGIN", "SUCCESS", ip),
                    Triple("MFA_LOGIN", "FAILURE", ip),
                ),
                auditEvents,
            )
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
        }
    }

    // 场景：修改密码后保留当前会话并撤销其他活动会话。
    @Test
    fun `修改密码保留当前会话并撤销其他活动会话`() {
        // Given：创建一个独立平台管理员，并为其签发两个有效会话。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "password-change-admin", false)
        val originalPassword = "Original-Password-2026"
        val replacementPassword = "Replacement-Password-2026"
        val passwordHash = CredentialHasher().hashPassword(originalPassword.toCharArray())
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(Tuple.of(testAdmin.id, testAdmin.username, passwordHash)),
        )
        try {
            val currentSession = await(
                service.login(testAdmin.username, originalPassword, null, "192.0.2.51", "password-change-test"),
            )
            val otherSession = await(
                service.login(testAdmin.username, originalPassword, null, "192.0.2.52", "password-change-test"),
            )

            // When：使用第一个会话完成密码修改。
            await(
                service.changePassword(
                    currentSession.admin,
                    originalPassword,
                    replacementPassword,
                    currentSession.sessionToken,
                    "192.0.2.51",
                ),
            )

            // Then：当前会话仍有效，另一个会话立即失效。
            assertEquals(testAdmin.id, await(service.authenticate(currentSession.sessionToken))?.id)
            assertEquals(null, await(service.authenticate(otherSession.sessionToken)))
            val sessionStates = await(
                database.preparedQuery(
                    """
                    SELECT
                        count(*) FILTER (WHERE revoked_at IS NULL) AS active,
                        count(*) FILTER (WHERE revoked_at IS NOT NULL) AS revoked
                    FROM iam.platform_admin_session
                    WHERE admin_id = $1
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            ).first()
            assertEquals(1L, sessionStates.getLong("active"))
            assertEquals(1L, sessionStates.getLong("revoked"))
        } finally {
            // 清理：禁用测试账号并撤销其所有剩余会话，避免影响后续测试。
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    """
                    UPDATE iam.platform_admin_session
                    SET revoked_at = clock_timestamp()
                    WHERE admin_id = $1 AND revoked_at IS NULL
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            )
        }
    }

    // 场景：并发修改同一管理员密码时仅一个更新可以提交。
    // 场景：会话登出后，即使旧密码正确，也不能再修改账号密码。
    @Test
    fun `已登出的会话不能继续修改密码`() {
        // Given：创建独立管理员并签发一个有效会话。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "revoked-password-change-admin", false)
        val oldPassword = "Revoked-Session-Old-Password-2026"
        val newPassword = "Revoked-Session-New-Password-2026"
        val ip = "192.0.2.93"
        val attemptKey = sha256Hex("$ip|${testAdmin.username.lowercase()}")
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(
                Tuple.of(
                    testAdmin.id,
                    testAdmin.username,
                    CredentialHasher().hashPassword(oldPassword.toCharArray()),
                ),
            ),
        )

        try {
            val login = await(
                service.login(testAdmin.username, oldPassword, null, ip, "revoked-password-change-test"),
            )

            // When：先撤销当前会话，再使用该旧会话尝试修改密码。
            await(service.logout(login.sessionToken, ip))
            val failure = runCatching {
                await(
                    service.changePassword(
                        login.admin,
                        oldPassword,
                        newPassword,
                        login.sessionToken,
                        ip,
                    ),
                )
            }.exceptionOrNull()

            // Then：服务层拒绝失效会话，原密码保持有效且不产生改密成功审计。
            val expiredFailure = generateSequence(failure) { it.cause }
                .firstOrNull { it is PlatformSessionExpiredException }
            assertTrue(expiredFailure is PlatformSessionExpiredException)
            assertEquals(null, await(service.authenticate(login.sessionToken)))
            val storedHash = await(
                database.preparedQuery(
                    "SELECT password_hash FROM iam.platform_admin WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getString("password_hash")
            val hasher = CredentialHasher()
            assertTrue(hasher.verifyPassword(oldPassword.toCharArray(), storedHash))
            assertFalse(hasher.verifyPassword(newPassword.toCharArray(), storedHash))
            val passwordChanges = await(
                database.preparedQuery(
                    """
                    SELECT count(*) AS total
                    FROM audit.platform_security_event
                    WHERE admin_id = $1 AND event_type = 'PASSWORD_CHANGED' AND outcome = 'SUCCESS'
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getLong("total")
            assertEquals(0L, passwordChanges)
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "DELETE FROM iam.platform_login_attempt WHERE key_hash = $1",
                ).execute(Tuple.of(attemptKey)),
            )
        }
    }

    // 场景：并发修改同一管理员密码时仅允许一个新密码生效。
    @Test
    fun `并发修改密码仅允许一个新密码生效`() {
        // Given：创建独立管理员，并先签发当前会话和另一个待撤销会话。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "password-race-admin", false)
        val originalPassword = "Password-Race-Original-2026"
        val firstPassword = "Password-Race-First-2026"
        val secondPassword = "Password-Race-Second-2026"
        val hasher = CredentialHasher()
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(Tuple.of(testAdmin.id, testAdmin.username, hasher.hashPassword(originalPassword.toCharArray()))),
        )

        try {
            val currentSession = await(
                service.login(testAdmin.username, originalPassword, null, "192.0.2.81", "password-race-test"),
            )
            val otherSession = await(
                service.login(testAdmin.username, originalPassword, null, "192.0.2.82", "password-race-test"),
            )

            // When：并发提交两个都基于旧密码的新密码修改请求。
            val changes = listOf(firstPassword, secondPassword).map { newPassword ->
                service.changePassword(
                    currentSession.admin,
                    originalPassword,
                    newPassword,
                    currentSession.sessionToken,
                    "192.0.2.81",
                ).toCompletionStage().toCompletableFuture().handle { _, failure -> failure == null }
            }
            CompletableFuture.allOf(*changes.toTypedArray()).get(60, TimeUnit.SECONDS)

            // Then：只有一个修改成功，最终密码哈希只匹配其中一个新密码。
            assertEquals(1, changes.count { it.join() })
            val storedHash = await(
                database.preparedQuery(
                    "SELECT password_hash FROM iam.platform_admin WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getString("password_hash")
            val firstPasswordMatches = hasher.verifyPassword(firstPassword.toCharArray(), storedHash)
            val secondPasswordMatches = hasher.verifyPassword(secondPassword.toCharArray(), storedHash)
            assertTrue(firstPasswordMatches != secondPasswordMatches)

            // Then：当前会话继续有效，另一个会话已被撤销，成功审计只写入一次。
            assertEquals(testAdmin.id, await(service.authenticate(currentSession.sessionToken))?.id)
            assertEquals(null, await(service.authenticate(otherSession.sessionToken)))
            val sessionStates = await(
                database.preparedQuery(
                    """
                    SELECT
                        count(*) FILTER (WHERE revoked_at IS NULL) AS active,
                        count(*) FILTER (WHERE revoked_at IS NOT NULL) AS revoked
                    FROM iam.platform_admin_session
                    WHERE admin_id = $1
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            ).first()
            assertEquals(1L, sessionStates.getLong("active"))
            assertEquals(1L, sessionStates.getLong("revoked"))
            val successfulChanges = await(
                database.preparedQuery(
                    """
                    SELECT count(*) AS total
                    FROM audit.platform_security_event
                    WHERE admin_id = $1 AND event_type = 'PASSWORD_CHANGED' AND outcome = 'SUCCESS'
                    """.trimIndent(),
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getLong("total")
            assertEquals(1L, successfulChanges)
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
        }
    }

    // 场景：管理员禁用与登录并发完成后不得保留可认证会话。
    @Test
    fun `管理员禁用与并发登录完成后会话不可认证`() {
        // Given：创建独立管理员，准备与禁用操作并发执行的正确凭据登录。
        val testAdmin = PlatformAdmin(UUID.randomUUID(), "disable-race-admin", false)
        val testPassword = "Disable-Race-Password-2026"
        val passwordHash = CredentialHasher().hashPassword(testPassword.toCharArray())
        await(
            database.preparedQuery(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
            ).execute(Tuple.of(testAdmin.id, testAdmin.username, passwordHash)),
        )

        try {
            // When：并发发起登录和管理员禁用，等待两个数据库操作全部结束。
            val login = service.login(
                testAdmin.username,
                testPassword,
                null,
                "192.0.2.71",
                "disable-race-test",
            ).toCompletionStage().toCompletableFuture()
            val disable = database.preparedQuery(
                "UPDATE iam.platform_admin SET disabled_at = clock_timestamp() WHERE id = $1",
            ).execute(Tuple.of(testAdmin.id)).toCompletionStage().toCompletableFuture()
            CompletableFuture.allOf(
                login.handle { _, _ -> null },
                disable,
            ).get(60, TimeUnit.SECONDS)

            // Then：无论登录先完成还是禁用先完成，禁用生效后都不能认证该会话。
            if (!login.isCompletedExceptionally && !login.isCancelled) {
                login.getNow(null)?.let { issued ->
                    assertEquals(null, await(service.authenticate(issued.sessionToken)))
                }
            }
            val disabled = await(
                database.preparedQuery(
                    "SELECT disabled_at IS NOT NULL AS is_disabled FROM iam.platform_admin WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            ).first().getBoolean("is_disabled")
            assertTrue(disabled)
        } finally {
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin SET disabled_at = COALESCE(disabled_at, clock_timestamp()) WHERE id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
            await(
                database.preparedQuery(
                    "UPDATE iam.platform_admin_session SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE admin_id = $1",
                ).execute(Tuple.of(testAdmin.id)),
            )
        }
    }

    private fun <T> await(future: Future<T>): T =
        future.toCompletionStage().toCompletableFuture().get(60, TimeUnit.SECONDS)

    private fun encryptSecret(secret: String, key: String): String {
        val iv = ByteArray(12).also(SecureRandom()::nextBytes)
        val keyBytes = MessageDigest.getInstance("SHA-256")
            .digest(key.toByteArray(StandardCharsets.UTF_8))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        return Base64.getEncoder().encodeToString(
            iv + cipher.doFinal(secret.toByteArray(StandardCharsets.UTF_8)),
        )
    }

    private fun totpCode(secret: String, counter: Long): String {
        val mac = Mac.getInstance("HmacSHA1")
        mac.init(SecretKeySpec(decodeBase32(secret), "HmacSHA1"))
        val digest = mac.doFinal(ByteBuffer.allocate(8).putLong(counter).array())
        val offset = digest.last().toInt() and 0x0f
        val binary = ((digest[offset].toInt() and 0x7f) shl 24) or
            ((digest[offset + 1].toInt() and 0xff) shl 16) or
            ((digest[offset + 2].toInt() and 0xff) shl 8) or
            (digest[offset + 3].toInt() and 0xff)
        return (binary % 1_000_000).toString().padStart(6, '0')
    }

    private fun decodeBase32(value: String): ByteArray {
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val result = ArrayList<Byte>()
        var buffer = 0
        var bits = 0
        value.forEach { character ->
            val digit = alphabet.indexOf(character)
            require(digit >= 0)
            buffer = (buffer shl 5) or digit
            bits += 5
            if (bits >= 8) {
                result += ((buffer shr (bits - 8)) and 0xff).toByte()
                bits -= 8
            }
        }
        return result.toByteArray()
    }

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

}
