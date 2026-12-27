package com.ztx.erp.auth

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.SchemaSynchronizer
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Row
import io.vertx.sqlclient.Tuple
import org.flywaydb.core.Flyway
import java.security.MessageDigest
import java.security.SecureRandom
import java.sql.DriverManager
import java.sql.Connection
import java.sql.SQLException
import java.util.Base64
import java.util.UUID

internal data class TenantRecord(
    val id: UUID,
    val code: String,
    val name: String,
    val status: String,
    val databaseName: String,
    val lastError: String?,
)

internal data class TenantProvisioningResult(
    val tenant: TenantRecord,
    val setupToken: String? = null,
)

internal fun normalizeTenantCode(code: String): String {
    val normalized = code.trim().lowercase()
    require(normalized.matches(Regex("[a-z][a-z0-9_-]{1,39}"))) {
        "租户编码须为 2–40 位小写字母、数字、下划线或连字符，且以字母开头"
    }
    return normalized
}

internal fun normalizeTenantName(name: String): String {
    val normalized = name.trim()
    require(normalized.length in 2..160) { "租户名称须为 2–160 个字符" }
    return normalized
}

/**
 * 将 Flyway 为原型租户创建的基础数据归属到真实租户。
 *
 * 每个租户数据库都先运行相同迁移，因此这些种子行已经存在于数据库中；
 * 这里更新 tenant_id，而不是复制固定主键。目标租户已有同业务键记录时保留其自定义数据。
 */
internal fun assignTenantDefaultData(connection: Connection, tenantId: UUID): Int {
    val prototypeTenantId = UUID.fromString("00000000-0000-0000-0000-000000000001")
    require(tenantId != prototypeTenantId) { "真实租户 ID 不能使用原型租户 ID" }

    fun moveRows(sql: String): Int =
        connection.prepareStatement(sql.trimIndent()).use { statement ->
            statement.setObject(1, tenantId)
            statement.setObject(2, prototypeTenantId)
            statement.setObject(3, tenantId)
            statement.executeUpdate()
        }

    var moved = 0
    moved += moveRows(
        """
        UPDATE platform.document_number_rule AS seed
        SET tenant_id = ?
        WHERE seed.tenant_id = ?
          AND NOT EXISTS (
              SELECT 1
              FROM platform.document_number_rule AS current_rule
              WHERE current_rule.tenant_id = ?
                AND current_rule.doctype = seed.doctype
          )
        """,
    )
    moved += moveRows(
        """
        UPDATE md.currency AS seed
        SET tenant_id = ?
        WHERE seed.tenant_id = ?
          AND NOT EXISTS (
              SELECT 1
              FROM md.currency AS current_currency
              WHERE current_currency.tenant_id = ?
                AND current_currency.currency_code = seed.currency_code
          )
        """,
    )
    moved += moveRows(
        """
        UPDATE md.unit AS seed
        SET tenant_id = ?
        WHERE seed.tenant_id = ?
          AND NOT EXISTS (
              SELECT 1
              FROM md.unit AS current_unit
              WHERE current_unit.tenant_id = ?
                AND current_unit.unit_code = seed.unit_code
          )
        """,
    )
    moved += moveRows(
        """
        UPDATE md.option_dictionary AS seed
        SET tenant_id = ?
        WHERE seed.tenant_id = ?
          AND NOT EXISTS (
              SELECT 1
              FROM md.option_dictionary AS current_dictionary
              WHERE current_dictionary.tenant_id = ?
                AND current_dictionary.dictionary_code = seed.dictionary_code
          )
        """,
    )
    moved += moveRows(
        """
        UPDATE md.option_dictionary_item AS seed
        SET tenant_id = ?
        WHERE seed.tenant_id = ?
          AND EXISTS (
              SELECT 1
              FROM md.option_dictionary AS dictionary
              WHERE dictionary.id = seed.option_dictionary_id
                AND dictionary.tenant_id = ?
          )
        """,
    )
    return moved
}

/** 数据库名只由不可变租户 UUID 生成；业务编码不参与基础设施身份命名。 */
internal fun tenantDatabaseName(id: UUID): String =
    "ztx_${id.toString().replace("-", "").take(8)}"

/**
 * 平台控制面租户生命周期。
 *
 * 注册表、开通任务与管理审计只写控制面数据库；租户业务数据库由服务端生成名称，
 * 通过 JDBC/Flyway 初始化。这里不创建公司、账簿、部门或工厂等企业内部组织模型。
 */
internal class TenantLifecycleService(
    private val vertx: Vertx,
    private val controlDatabase: Pool,
    private val maintenanceDatabaseJdbcUrl: String,
    private val databaseUser: String,
    private val databasePassword: String,
    private val metadataRegistry: MetadataRegistry,
) {
    fun list(): Future<List<TenantRecord>> =
        controlDatabase.preparedQuery(
            """
            SELECT id::text AS id, code, name, status, database_name, last_error
            FROM platform.tenant
            ORDER BY created_at DESC
            """.trimIndent(),
        ).execute().map { rows -> rows.map(::toTenantRecord) }

    fun create(code: String, name: String, actor: PlatformAdmin): Future<TenantProvisioningResult> {
        val normalizedCode = try {
            normalizeTenantCode(code)
        } catch (failure: IllegalArgumentException) {
            return Future.failedFuture(failure)
        }
        val normalizedName = name.trim()
        if (normalizedName.length !in 2..160) {
            return Future.failedFuture(IllegalArgumentException("租户名称须为 2–160 个字符"))
        }

        val id = UUID.randomUUID()
        val dbName = tenantDatabaseName(id)
        return controlDatabase.withTransaction<TenantRecord> { connection ->
            connection.preparedQuery(
                """
                INSERT INTO platform.tenant (id, code, name, status, database_name)
                VALUES ($1, $2, $3, 'PENDING', $4)
                ON CONFLICT (code) DO NOTHING
                """.trimIndent(),
            ).execute(Tuple.of(id, normalizedCode, normalizedName, dbName)).compose {
                connection.preparedQuery(
                    """
                    SELECT id::text AS id, code, name, status, database_name, last_error
                    FROM platform.tenant
                    WHERE code = $1
                    """.trimIndent(),
                ).execute(Tuple.of(normalizedCode)).map { rows ->
                    require(rows.size() == 1) { "租户注册失败" }
                    toTenantRecord(rows.first())
                }
            }
        }.compose<TenantProvisioningResult> { tenant: TenantRecord ->
            when (tenant.status) {
                "ACTIVE", "INACTIVE" -> Future.succeededFuture<TenantProvisioningResult>(
                    TenantProvisioningResult(tenant),
                )
                else -> provision(tenant, actor)
            }
        }
    }

    fun retry(tenantId: UUID, actor: PlatformAdmin): Future<TenantProvisioningResult> =
        find(tenantId).compose { tenant ->
            if (tenant.status != "FAILED" && tenant.status != "PROVISIONING") {
                return@compose Future.failedFuture<TenantProvisioningResult>(
                    IllegalStateException("只有开通失败或开通租约过期的租户可以重试"),
                )
            }
            provision(tenant, actor)
        }

    fun enable(tenantId: UUID, actor: PlatformAdmin): Future<TenantRecord> =
        changeStatus(tenantId, expected = "INACTIVE", target = "ACTIVE", actor = actor)

    fun disable(tenantId: UUID, actor: PlatformAdmin): Future<TenantRecord> =
        changeStatus(tenantId, expected = "ACTIVE", target = "INACTIVE", actor = actor)

    fun updateDetails(tenantId: UUID, code: String, name: String, actor: PlatformAdmin): Future<TenantRecord> {
        val normalizedCode = try {
            normalizeTenantCode(code)
        } catch (failure: IllegalArgumentException) {
            return Future.failedFuture(failure)
        }
        val normalizedName = try {
            normalizeTenantName(name)
        } catch (failure: IllegalArgumentException) {
            return Future.failedFuture(failure)
        }
        return controlDatabase.withTransaction<TenantRecord> { connection ->
            connection.preparedQuery(
                """
                UPDATE platform.tenant
                SET code = $1, name = $2, updated_at = clock_timestamp()
                WHERE id = $3
                RETURNING id::text AS id, code, name, status, database_name, last_error
                """.trimIndent(),
            ).execute(Tuple.of(normalizedCode, normalizedName, tenantId)).compose { rows ->
                if (rows.size() != 1) {
                    return@compose Future.failedFuture<TenantRecord>(IllegalArgumentException("租户不存在"))
                }
                val tenant = toTenantRecord(rows.first())
                connection.preparedQuery(
                    """
                    INSERT INTO audit.tenant_event (id, tenant_id, actor_admin_id, action, details)
                    VALUES ($1, $2, $3, 'TENANT_DETAILS_UPDATED', $4::jsonb)
                    """.trimIndent(),
                ).execute(Tuple.of(UUID.randomUUID(), tenantId, actor.id, JsonObject().put("code", normalizedCode).put("name", normalizedName).encode()))
                    .map { tenant }
            }
        }
    }

    /** 为已开通但尚未初始化管理员的租户重新签发一次性初始化凭据，供失败恢复使用。 */
    fun issueTenantAdminSetupToken(code: String): Future<String> {
        val normalizedCode = code.trim().lowercase()
        if (!normalizedCode.matches(Regex("[a-z][a-z0-9_-]{1,39}"))) {
            return Future.failedFuture(IllegalArgumentException("租户编码格式不正确"))
        }
        return activeDatabaseName(normalizedCode).compose { databaseName ->
            val token = randomToken()
            val blocking: () -> String = {
                DriverManager.getConnection(tenantJdbcUrl(databaseName), databaseUser, databasePassword).use { connection ->
                    connection.autoCommit = false
                    try {
                        val adminExists = connection.prepareStatement(
                            "SELECT EXISTS (SELECT 1 FROM iam.tenant_user WHERE role = 'TENANT_ADMIN')",
                        ).use { statement ->
                            statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
                        }
                        require(!adminExists) { "租户管理员已初始化，拒绝重新签发初始化凭据" }
                        connection.createStatement().use { it.executeUpdate("DELETE FROM iam.tenant_admin_setup_token WHERE consumed_at IS NULL") }
                        connection.prepareStatement(
                            """
                            INSERT INTO iam.tenant_admin_setup_token (id, token_hash, expires_at)
                            VALUES (?, ?, clock_timestamp() + INTERVAL '24 hours')
                            """.trimIndent(),
                        ).use { statement ->
                            statement.setObject(1, UUID.randomUUID())
                            statement.setString(2, sha256Hex(token))
                            statement.executeUpdate()
                        }
                        connection.commit()
                    } catch (failure: Throwable) {
                        connection.rollback()
                        throw failure
                    }
                }
                token
            }
            vertx.executeBlocking(blocking, false)
        }
    }

    /** 公开的租户首管理员初始化只使用租户编码定位；数据库名由控制面注册表解析。 */
    fun initializeTenantAdmin(
        code: String,
        token: String,
        username: String,
        password: String,
    ): Future<Void> {
        val normalizedCode = code.trim().lowercase()
        val normalizedUsername = username.trim()
        if (!normalizedCode.matches(Regex("[a-z][a-z0-9_-]{1,39}"))) {
            return Future.failedFuture(IllegalArgumentException("租户编码格式不正确"))
        }
        if (!normalizedUsername.matches(Regex("[A-Za-z0-9._-]{3,80}"))) {
            return Future.failedFuture(IllegalArgumentException("管理员账号格式不正确"))
        }
        if (!validPassword(password)) {
            return Future.failedFuture(IllegalArgumentException("密码至少 8 位，且必须同时包含字母和数字"))
        }
        if (token.isBlank()) {
            return Future.failedFuture(IllegalArgumentException("租户管理员初始化凭据无效或已过期"))
        }

        return activeDatabaseName(normalizedCode).compose { databaseName ->
            val jdbcUrl = tenantJdbcUrl(databaseName)
            val tokenHash = sha256Hex(token)
            val blockingSupplier: () -> Unit = {
                // PBKDF2 属于 CPU 密集型工作，放在线程池执行，避免阻塞 Vert.x Event Loop。
                val passwordHash = hashPassword(password)
                DriverManager.getConnection(jdbcUrl, databaseUser, databasePassword).use { connection ->
                    connection.autoCommit = false
                    try {
                        val tokenId = connection.prepareStatement(
                            """
                            SELECT id
                            FROM iam.tenant_admin_setup_token
                            WHERE token_hash = ?
                              AND consumed_at IS NULL
                              AND expires_at > clock_timestamp()
                            FOR UPDATE
                            """.trimIndent(),
                        ).use { statement ->
                            statement.setString(1, tokenHash)
                            statement.executeQuery().use { rows ->
                                if (rows.next()) rows.getObject("id", UUID::class.java) else null
                            }
                        } ?: throw IllegalArgumentException("租户管理员初始化凭据无效或已过期")

                        val adminExists = connection.prepareStatement(
                            "SELECT EXISTS (SELECT 1 FROM iam.tenant_user WHERE role = 'TENANT_ADMIN')",
                        ).use { statement ->
                            statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
                        }
                        require(!adminExists) { "租户管理员已初始化" }

                        val adminId = UUID.randomUUID()
                        connection.prepareStatement(
                            """
                            INSERT INTO iam.tenant_user (id, username, password_hash, role, status)
                            VALUES (?, ?, ?, 'TENANT_ADMIN', 'ACTIVE')
                            """.trimIndent(),
                        ).use { statement ->
                            statement.setObject(1, adminId)
                            statement.setString(2, normalizedUsername)
                            statement.setString(3, passwordHash)
                            statement.executeUpdate()
                        }
                        connection.prepareStatement(
                            """
                            UPDATE iam.tenant_admin_setup_token
                            SET consumed_at = clock_timestamp()
                            WHERE id = ? AND consumed_at IS NULL
                            """.trimIndent(),
                        ).use { statement ->
                            statement.setObject(1, tokenId)
                            check(statement.executeUpdate() == 1) { "租户管理员初始化凭据已被使用" }
                        }
                        connection.prepareStatement(
                            """
                            INSERT INTO audit.tenant_security_event
                                (id, user_id, event_type, outcome, details)
                            VALUES (?, ?, 'ADMIN_INITIALIZED', 'SUCCESS', '{}'::jsonb)
                            """.trimIndent(),
                        ).use { statement ->
                            statement.setObject(1, UUID.randomUUID())
                            statement.setObject(2, adminId)
                            statement.executeUpdate()
                        }
                        connection.commit()
                    } catch (failure: Throwable) {
                        connection.rollback()
                        throw failure
                    }
                }
                Unit
            }
            val blocking: Future<Unit> = vertx.executeBlocking(blockingSupplier, false)
            blocking.mapEmpty()
        }
    }

    private fun provision(tenant: TenantRecord, actor: PlatformAdmin): Future<TenantProvisioningResult> =
        claim(tenant.id).compose { claimed ->
            if (!claimed) {
                return@compose find(tenant.id).map { TenantProvisioningResult(it) }
            }
            val taskId = UUID.randomUUID()
            createTask(taskId, tenant.id).compose {
                val provisionSupplier: () -> String = { provisionDatabase(tenant) }
                val provisionFuture: Future<String> = vertx.executeBlocking(provisionSupplier, false)
                provisionFuture.compose { setupToken ->
                    finishTask(taskId, tenant.id, true, null, actor, "TENANT_PROVISIONED")
                        .map { TenantProvisioningResult(it, setupToken) }
                }.recover { failure ->
                    val message = (failure.message ?: failure.javaClass.simpleName).take(2000)
                    finishTask(taskId, tenant.id, false, message, actor, "TENANT_PROVISION_FAILED")
                        .compose<TenantProvisioningResult> {
                            Future.failedFuture("租户开通失败：$message")
                        }
                }
            }
        }

    private fun provisionDatabase(tenant: TenantRecord): String {
        createDatabaseIfMissing(tenant.databaseName)
        val jdbcUrl = tenantJdbcUrl(tenant.databaseName)
        Flyway.configure()
            .dataSource(jdbcUrl, databaseUser, databasePassword)
            .locations("classpath:db/migration")
            .schemas("platform", "pur", "md", "mfg")
            .defaultSchema("platform")
            .load()
            .migrate()

        // 与主服务启动采用同一套 Metadata Schema 规划与兼容性检查。
        SchemaSynchronizer(jdbcUrl, databaseUser, databasePassword).synchronize(metadataRegistry)

        val setupToken = randomToken()
        DriverManager.getConnection(jdbcUrl, databaseUser, databasePassword).use { connection ->
            connection.autoCommit = false
            try {
                connection.prepareStatement(
                    """
                    INSERT INTO platform.tenant_info (id, code, name)
                    VALUES (?, ?, ?)
                    ON CONFLICT (id) DO NOTHING
                    """.trimIndent(),
                ).use { statement ->
                    statement.setObject(1, tenant.id)
                    statement.setString(2, tenant.code)
                    statement.setString(3, tenant.name)
                    statement.executeUpdate()
                }
                assignTenantDefaultData(connection, tenant.id)
                connection.createStatement().use { statement ->
                    statement.executeUpdate(
                        "DELETE FROM iam.tenant_admin_setup_token WHERE consumed_at IS NULL",
                    )
                }
                connection.prepareStatement(
                    """
                    INSERT INTO iam.tenant_admin_setup_token (id, token_hash, expires_at)
                    VALUES (?, ?, clock_timestamp() + INTERVAL '24 hours')
                    """.trimIndent(),
                ).use { statement ->
                    statement.setObject(1, UUID.randomUUID())
                    statement.setString(2, sha256Hex(setupToken))
                    statement.executeUpdate()
                }
                connection.commit()
            } catch (failure: Throwable) {
                connection.rollback()
                throw failure
            }
        }
        return setupToken
    }

    private fun createDatabaseIfMissing(databaseName: String) {
        require(databaseName.matches(Regex("(?:ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})"))) {
            "生成的租户数据库名称不合法"
        }
        DriverManager.getConnection(maintenanceDatabaseJdbcUrl, databaseUser, databasePassword).use { connection ->
            val exists = connection.prepareStatement(
                "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ?)",
            ).use { statement ->
                statement.setString(1, databaseName)
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
            if (!exists) {
                try {
                    connection.createStatement().use { statement ->
                        statement.execute("CREATE DATABASE \"$databaseName\"")
                    }
                } catch (failure: SQLException) {
                    if (failure.sqlState != "42P04") throw failure
                }
            }
        }
    }

    private fun claim(tenantId: UUID): Future<Boolean> =
        controlDatabase.preparedQuery(
            """
            UPDATE platform.tenant
            SET status = 'PROVISIONING',
                last_error = NULL,
                provisioning_lease_until = clock_timestamp() + INTERVAL '30 minutes',
                updated_at = clock_timestamp()
            WHERE id = $1
              AND (
                status IN ('PENDING', 'FAILED')
                OR (status = 'PROVISIONING' AND provisioning_lease_until < clock_timestamp())
              )
            RETURNING id
            """.trimIndent(),
        ).execute(Tuple.of(tenantId)).map { rows -> rows.size() == 1 }

    private fun createTask(taskId: UUID, tenantId: UUID): Future<Void> =
        controlDatabase.preparedQuery(
            """
            INSERT INTO platform.tenant_provisioning_task (id, tenant_id, status, attempt)
            SELECT $1, $2, 'RUNNING',
                   COALESCE((SELECT MAX(attempt) + 1
                             FROM platform.tenant_provisioning_task
                             WHERE tenant_id = $2), 1)
            """.trimIndent(),
        ).execute(Tuple.of(taskId, tenantId)).mapEmpty()

    private fun finishTask(
        taskId: UUID,
        tenantId: UUID,
        success: Boolean,
        error: String?,
        actor: PlatformAdmin,
        action: String,
    ): Future<TenantRecord> =
        controlDatabase.withTransaction<TenantRecord> { connection ->
            val status = if (success) "ACTIVE" else "FAILED"
            val taskStatus = if (success) "SUCCEEDED" else "FAILED"
            connection.preparedQuery(
                """
                UPDATE platform.tenant_provisioning_task
                SET status = $1, error_message = $2, completed_at = clock_timestamp()
                WHERE id = $3
                """.trimIndent(),
            ).execute(Tuple.of(taskStatus, error, taskId)).compose {
                connection.preparedQuery(
                    """
                    UPDATE platform.tenant
                    SET status = $1,
                        last_error = $2,
                        provisioning_lease_until = NULL,
                        provisioned_at = CASE
                            WHEN $4 THEN clock_timestamp()
                            ELSE provisioned_at
                        END,
                        updated_at = clock_timestamp()
                    WHERE id = $3
                    """.trimIndent(),
                ).execute(Tuple.of(status, error, tenantId, success))
            }.compose {
                connection.preparedQuery(
                    """
                    INSERT INTO audit.tenant_event (id, tenant_id, actor_admin_id, action, details)
                    VALUES ($1, $2, $3, $4, $5::jsonb)
                    """.trimIndent(),
                ).execute(
                    Tuple.of(
                        UUID.randomUUID(),
                        tenantId,
                        actor.id,
                        action,
                        JsonObject().put("error", error).encode(),
                    ),
                )
            }.compose {
                connection.preparedQuery(
                    """
                    SELECT id::text AS id, code, name, status, database_name, last_error
                    FROM platform.tenant
                    WHERE id = $1
                    """.trimIndent(),
                ).execute(Tuple.of(tenantId)).map { rows ->
                    require(rows.size() == 1) { "租户注册记录不存在" }
                    toTenantRecord(rows.first())
                }
            }
        }

    private fun changeStatus(
        tenantId: UUID,
        expected: String,
        target: String,
        actor: PlatformAdmin,
    ): Future<TenantRecord> =
        controlDatabase.withTransaction<TenantRecord> { connection ->
            connection.preparedQuery(
                """
                UPDATE platform.tenant
                SET status = $1, updated_at = clock_timestamp()
                WHERE id = $2 AND status = $3
                RETURNING id::text AS id, code, name, status, database_name, last_error
                """.trimIndent(),
            ).execute(Tuple.of(target, tenantId, expected)).compose { rows ->
                if (rows.size() != 1) {
                    return@compose Future.failedFuture<TenantRecord>(
                        IllegalStateException("租户状态已变化或当前状态不允许此操作"),
                    )
                }
                val tenant = toTenantRecord(rows.first())
                connection.preparedQuery(
                    """
                    INSERT INTO audit.tenant_event (id, tenant_id, actor_admin_id, action)
                    VALUES ($1, $2, $3, $4)
                    """.trimIndent(),
                ).execute(Tuple.of(UUID.randomUUID(), tenantId, actor.id, "TENANT_$target"))
                    .map { tenant }
            }
        }

    private fun find(tenantId: UUID): Future<TenantRecord> =
        controlDatabase.preparedQuery(
            """
            SELECT id::text AS id, code, name, status, database_name, last_error
            FROM platform.tenant
            WHERE id = $1
            """.trimIndent(),
        ).execute(Tuple.of(tenantId)).map { rows ->
            require(rows.size() == 1) { "租户不存在" }
            toTenantRecord(rows.first())
        }

    private fun activeDatabaseName(code: String): Future<String> =
        controlDatabase.preparedQuery(
            """
            SELECT database_name
            FROM platform.tenant
            WHERE code = $1 AND status = 'ACTIVE'
            """.trimIndent(),
        ).execute(Tuple.of(code)).map { rows ->
            require(rows.size() == 1) { "租户不存在或已停用" }
            rows.first().getString("database_name")
        }

    private fun tenantJdbcUrl(databaseName: String): String {
        require(databaseName.matches(Regex("(?:ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})"))) {
            "租户数据库名称不合法"
        }
        val prefix = maintenanceDatabaseJdbcUrl.substringBeforeLast('/')
        return "$prefix/$databaseName"
    }

    private fun toTenantRecord(row: Row): TenantRecord =
        TenantRecord(
            UUID.fromString(row.getString("id")),
            row.getString("code"),
            row.getString("name"),
            row.getString("status"),
            row.getString("database_name"),
            row.getString("last_error"),
        )

    private fun hashPassword(password: String): String {
        val chars = password.toCharArray()
        return try {
            CredentialHasher().hashPassword(chars)
        } finally {
            chars.fill('\u0000')
        }
    }

    private fun validPassword(password: String): Boolean =
        password.length >= 8 && password.any(Char::isLetter) && password.any(Char::isDigit)

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun randomToken(): String {
        val bytes = ByteArray(32).also(RANDOM::nextBytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    private companion object {
        val RANDOM = SecureRandom()
    }
}

internal class TenantLifecycleRoutes(
    private val authService: PlatformAuthService,
    private val tenantService: TenantLifecycleService,
) {
    fun register(router: Router) {
        router.get("/api/v1/platform/tenants").handler { context ->
            withAdmin(context) {
                tenantService.list().onSuccess { tenants ->
                    val items = JsonArray()
                    tenants.forEach { items.add(toJson(it)) }
                    context.response()
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(JsonObject().put("items", items).encode())
                }.onFailure { fail(context, it, 503) }
            }
        }
        router.post("/api/v1/platform/tenants").handler { context ->
            withAdmin(context) { admin ->
                val body = context.body().asJsonObject() ?: JsonObject()
                tenantService.create(
                    body.getString("code", ""),
                    body.getString("name", ""),
                    admin,
                ).onSuccess { result ->
                    context.response()
                        .setStatusCode(201)
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(
                            JsonObject()
                                .put("tenant", toJson(result.tenant))
                                .put("setupToken", result.setupToken)
                                .encode(),
                        )
                }.onFailure { failure ->
                    val status = when {
                        failure.message?.startsWith("租户开通失败") == true -> 503
                        failure is IllegalArgumentException -> 400
                        else -> 409
                    }
                    fail(context, failure, status)
                }
            }
        }
        router.patch("/api/v1/platform/tenants/:id").handler { context ->
            withTenantAdmin(context) { admin, id ->
                val body = context.body().asJsonObject() ?: JsonObject()
                tenantService.updateDetails(id, body.getString("code", ""), body.getString("name", ""), admin).onSuccess { tenant ->
                    context.response()
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { failure ->
                    if ((failure is SQLException && failure.sqlState == "23505") || failure.message?.contains("uq_platform_tenant_code") == true) {
                        fail(context, IllegalStateException("租户编码已被使用"), 409)
                    } else {
                        fail(context, failure, if (failure is IllegalArgumentException) 400 else 409)
                    }
                }
            }
        }
        router.post("/api/v1/platform/tenants/:id/enable").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.enable(id, admin).onSuccess { tenant ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { fail(context, it, 409) }
            }
        }
        router.post("/api/v1/platform/tenants/:id/disable").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.disable(id, admin).onSuccess { tenant ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { fail(context, it, 409) }
            }
        }
        router.post("/api/v1/platform/tenants/:id/retry").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.retry(id, admin).onSuccess { result ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(
                            JsonObject()
                                .put("tenant", toJson(result.tenant))
                                .put("setupToken", result.setupToken)
                                .encode(),
                        )
                }.onFailure { failure ->
                    fail(context, failure, if (failure.message?.startsWith("租户开通失败") == true) 503 else 409)
                }
            }
        }
        router.post("/api/v1/tenant/setup").handler { context ->
            val body = context.body().asJsonObject() ?: JsonObject()
            tenantService.initializeTenantAdmin(
                body.getString("tenantCode", ""),
                body.getString("token", ""),
                body.getString("username", ""),
                body.getString("password", ""),
            ).onSuccess {
                context.response().setStatusCode(201).end()
            }.onFailure { failure ->
                fail(context, failure, if (failure is IllegalArgumentException) 400 else 503)
            }
        }
    }

    private fun withAdmin(context: RoutingContext, action: (PlatformAdmin) -> Unit) {
        val token = platformSessionToken(context)
        if (token == null) {
            fail(context, IllegalStateException("平台登录已失效"), 401)
            return
        }
        authService.authenticate(token).onSuccess { admin ->
            if (admin == null) fail(context, IllegalStateException("平台登录已失效"), 401)
            else action(admin)
        }.onFailure { fail(context, it, 503) }
    }

    private fun withTenantAdmin(context: RoutingContext, action: (PlatformAdmin, UUID) -> Unit) =
        withAdmin(context) { admin ->
            val tenantId = runCatching { UUID.fromString(context.pathParam("id")) }.getOrNull()
            if (tenantId == null) fail(context, IllegalArgumentException("租户 ID 格式不正确"), 400)
            else action(admin, tenantId)
        }

    private fun platformSessionToken(context: RoutingContext): String? =
        context.request().getHeader("cookie")
            ?.split(';')
            ?.firstNotNullOfOrNull { part ->
                val separator = part.indexOf('=')
                if (separator <= 0 || part.substring(0, separator).trim() != "ztx_platform_session") null
                else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
            }

    private fun toJson(tenant: TenantRecord): JsonObject =
        JsonObject()
            .put("id", tenant.id.toString())
            .put("code", tenant.code)
            .put("name", tenant.name)
            .put("status", tenant.status)
            .put("databaseName", tenant.databaseName)
            .put("lastError", tenant.lastError)

    private fun fail(context: RoutingContext, failure: Throwable, status: Int) {
        if (context.response().ended()) return
        val code = when (status) {
            400 -> "TENANT_BAD_REQUEST"
            401 -> "PLATFORM_AUTH_REQUIRED"
            409 -> "TENANT_STATE_CONFLICT"
            503 -> "TENANT_SERVICE_UNAVAILABLE"
            else -> "TENANT_REQUEST_FAILED"
        }
        val serverFailure = status >= 500
        val message = if (serverFailure) "租户服务暂不可用，请稍后重试"
        else failure.message ?: "租户请求被拒绝"
        if (serverFailure) {
            System.getLogger(TenantLifecycleRoutes::class.java.name).log(
                System.Logger.Level.ERROR,
                "Tenant lifecycle failure",
                failure,
            )
        }
        context.response()
            .setStatusCode(status)
            .putHeader("cache-control", "no-store")
            .putHeader("content-type", "application/json")
            .end(
                JsonObject()
                    .put("error", JsonObject().put("code", code).put("message", message))
                    .encode(),
            )
    }
}
