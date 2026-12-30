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
import java.sql.DriverManager
import java.util.UUID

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

        private fun createPostgresContainer(): PostgreSQLContainer<*> {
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
            val insertAdmin = connection.prepareStatement(
                "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES (?, ?, ?)",
            )
            insertAdmin.use { statement ->
                statement.setObject(1, ownerAdminId)
                statement.setString(2, "tenant-auth-test-owner")
                statement.setString(3, "test-owner-password-hash")
                statement.executeUpdate()
            }
            val insertTenantSql = """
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
            val insertTenantInfo = connection.prepareStatement(
                "INSERT INTO platform.tenant_info (id, code, name) VALUES (?, ?, ?)",
            )
            insertTenantInfo.use { statement ->
                statement.setObject(1, tenantId)
                statement.setString(2, tenantCode)
                statement.setString(3, "Tenant Auth Test")
                statement.executeUpdate()
            }
            val insertTenantUser = connection.prepareStatement(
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

    private fun readPasswordHash(): String {
        val connection = DriverManager.getConnection(tenantJdbcUrl, postgres.username, postgres.password)
        return connection.use { database ->
            val statement = database.prepareStatement(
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
            val statement = database.prepareStatement(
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
