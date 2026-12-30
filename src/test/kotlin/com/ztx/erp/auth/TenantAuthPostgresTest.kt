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
        val postgres = PostgreSQLContainer("postgres:18.6")
            .withDatabaseName("ztx_tenant_auth_control_test")
            .withUsername("ztx")
            .withPassword("ztx_local_dev_only")
    }

    @BeforeAll
    fun initializeTenant() {
        val controlJdbcUrl = postgres.jdbcUrl
        Flyway.configure()
            .dataSource(controlJdbcUrl, postgres.username, postgres.password)
            .locations("classpath:db/platform-migration")
            .schemas("platform", "iam", "audit")
            .defaultSchema("platform")
            .load()
            .migrate()

        tenantJdbcUrl = tenantJdbcUrl(tenantDatabaseName)
        DriverManager.getConnection(controlJdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE DATABASE \"$tenantDatabaseName\"")
            }
        }
        Flyway.configure()
            .dataSource(tenantJdbcUrl, postgres.username, postgres.password)
            .locations("classpath:db/migration")
            .schemas("platform", "pur", "md", "mfg")
            .defaultSchema("platform")
            .load()
            .migrate()

        vertx = Vertx.vertx()
        controlDatabase = PgBuilder.pool()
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

        metadata = MetadataRegistry.loadAll()
        val passwordHasher = CredentialHasher()
        DriverManager.getConnection(controlJdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.prepareStatement(
                """
                INSERT INTO iam.platform_admin (id, username, password_hash)
                VALUES (?, ?, ?)
                """.trimIndent(),
            ).use { statement ->
                statement.setObject(1, ownerAdminId)
                statement.setString(2, "tenant-auth-test-owner")
                statement.setString(3, "test-owner-password-hash")
                statement.executeUpdate()
            }
            connection.prepareStatement(
                """
                INSERT INTO platform.tenant (
                    id, tenant_code, tenant_name, status, database_name, created_by, modified_by
                ) VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)
                """.trimIndent(),
            ).use { statement ->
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
            connection.prepareStatement(
                "INSERT INTO platform.tenant_info (id, code, name) VALUES (?, ?, ?)",
            ).use { statement ->
                statement.setObject(1, tenantId)
                statement.setString(2, tenantCode)
                statement.setString(3, "Tenant Auth Test")
                statement.executeUpdate()
            }
            connection.prepareStatement(
                """
                INSERT INTO iam.tenant_user (id, username, password_hash, role)
                VALUES (?, ?, ?, 'TENANT_ADMIN')
                """.trimIndent(),
            ).use { statement ->
                statement.setObject(1, tenantUserId)
                statement.setString(2, username)
                statement.setString(3, passwordHasher.hashPassword(oldPassword.toCharArray()))
                statement.executeUpdate()
            }
        }

        service = TenantAuthService(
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
        val login = await(
            service.login(
                tenantCode,
                username,
                oldPassword,
                sourceIp,
                "tenant-auth-stale-session-test",
            ),
        )
        val cookie = "${TenantAuthService.SESSION_COOKIE}=$tenantId.${login.rawToken}"
        val session = await(service.resolveSessionCookie(cookie))
            ?: error("登录成功后应能解析租户会话")

        try {
            // When：先撤销当前会话，并确认后续请求无法重新解析该会话。
            await(service.logout(cookie, sourceIp))
            assertEquals(null, await(service.resolveSessionCookie(cookie)))

            // When：使用已解析的旧会话对象尝试修改密码。
            val failure = runCatching {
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
            val storedHash = DriverManager.getConnection(
                tenantJdbcUrl,
                postgres.username,
                postgres.password,
            ).use { connection ->
                connection.prepareStatement(
                    "SELECT password_hash FROM iam.tenant_user WHERE id = ?",
                ).use { statement ->
                    statement.setObject(1, tenantUserId)
                    statement.executeQuery().use { rows ->
                        check(rows.next())
                        rows.getString("password_hash")
                    }
                }
            }
            val hasher = CredentialHasher()
            assertTrue(hasher.verifyPassword(oldPassword.toCharArray(), storedHash))
            assertFalse(hasher.verifyPassword(newPassword.toCharArray(), storedHash))

            // Then：失效会话不能认证，且没有写入密码修改成功审计。
            val passwordChanges = DriverManager.getConnection(
                tenantJdbcUrl,
                postgres.username,
                postgres.password,
            ).use { connection ->
                connection.prepareStatement(
                    """
                    SELECT count(*)
                    FROM audit.tenant_security_event
                    WHERE user_id = ? AND event_type = 'PASSWORD_CHANGED' AND outcome = 'SUCCESS'
                    """.trimIndent(),
                ).use { statement ->
                    statement.setObject(1, tenantUserId)
                    statement.executeQuery().use { rows ->
                        check(rows.next())
                        rows.getLong(1)
                    }
                }
            }
            assertEquals(0L, passwordChanges)
        } finally {
            session.poolLease.release()
        }
    }

    private fun tenantJdbcUrl(databaseName: String): String =
        "jdbc:postgresql://${postgres.host}:${postgres.getMappedPort(5432)}/$databaseName"

    private fun <T> await(future: Future<T>): T =
        future.toCompletionStage().toCompletableFuture().join()
}
