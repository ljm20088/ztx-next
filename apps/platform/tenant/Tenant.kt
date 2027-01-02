package com.ztx.erp.auth

import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.ZExtend
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.TenantDatabaseNames
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import io.vertx.pgclient.PgException
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Row
import io.vertx.sqlclient.Tuple
import java.security.MessageDigest
import java.security.SecureRandom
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
    val version: Long,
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

internal fun tenantUniqueConstraintFailure(constraint: String?, detail: String?): DocumentValidationException {
    val identity = "${constraint.orEmpty()} ${detail.orEmpty()}".lowercase()
    return when {
        "database_name" in identity ->
            DocumentValidationException("租户数据库名称已被占用，请重试开通", "databaseName", "TENANT_DATABASE_NAME_CONFLICT")
        "tenant_code" in identity ->
            DocumentValidationException("租户编码已被使用", "tenant_code", "TENANT_CODE_CONFLICT")
        else ->
            DocumentValidationException("租户记录存在唯一性冲突", "tenant", "TENANT_UNIQUE_CONFLICT")
    }
}

internal fun tenantUniqueConstraintFailure(failure: Throwable): DocumentValidationException? =
    when (failure) {
        is PgException ->
            if (failure.sqlState == "23505") tenantUniqueConstraintFailure(failure.constraint, failure.detail) else null
        is SQLException ->
            if (failure.sqlState == "23505") tenantUniqueConstraintFailure(null, failure.message) else null
        else -> null
    }

/** 数据库名只由不可变租户 UUID 生成；业务编码不参与基础设施身份命名。 */
internal fun tenantDatabaseName(id: UUID): String = TenantDatabaseNames.forTenant(id)

/**
 * 平台控制面租户生命周期。
 *
 * 注册表、开通任务与管理审计只写控制面数据库；租户业务数据库由服务端生成名称，
 * 数据库准备由 Runtime 基础设施执行，租户业务状态与数据仍由本 DocType 编排。这里不创建公司、账簿、部门或工厂等企业内部组织模型。
 */
@ZExtend(doctype = "Platform Tenant")
internal class PlatformTenant(
    private val vertx: Vertx,
    private val controlDatabase: Pool,
    private val tenantDatabaseProvisioner: TenantDatabaseProvisioner,
) : DocumentBehaviorExtension {
    override fun invokeAction(action: String, context: ApiContext): Future<JsonObject>? =
        try {
            when (action) {
                "create" -> createAction(context)
                "update" -> updateAction(context)
                "enable" -> changeStatusAction(context, enabled = true)
                "disable" -> changeStatusAction(context, enabled = false)
                "retry" -> retryAction(context)
                else -> null
            }
        } catch (failure: Throwable) {
            Future.failedFuture(failure)
        }

    private fun createAction(context: ApiContext): Future<JsonObject> =
        create(context.body.getString("code", ""), context.body.getString("name", ""), context.request.userId)
            .map { result -> JsonObject().put("tenant", tenantJson(result.tenant)).put("setupToken", result.setupToken) }
            .mapTenantFailure()

    private fun updateAction(context: ApiContext): Future<JsonObject> =
        updateDetails(
            actionTenantId(context),
            context.body.getString("code", ""),
            context.body.getString("name", ""),
            context.body.getLong("version") ?: throw DocumentValidationException("缺少版本号", "version", "VERSION_REQUIRED"),
            context.request.userId,
        ).map(::tenantJson).mapTenantFailure()

    private fun changeStatusAction(context: ApiContext, enabled: Boolean): Future<JsonObject> =
        (if (enabled) enable(actionTenantId(context), context.request.userId)
        else disable(actionTenantId(context), context.request.userId))
            .map(::tenantJson)
            .mapTenantFailure()

    private fun retryAction(context: ApiContext): Future<JsonObject> =
        retry(actionTenantId(context), context.request.userId)
            .map { result -> JsonObject().put("tenant", tenantJson(result.tenant)).put("setupToken", result.setupToken) }
            .mapTenantFailure()

    private fun actionTenantId(context: ApiContext): UUID =
        runCatching { UUID.fromString(context.body.getString("id")) }
            .getOrElse { throw IllegalArgumentException("租户 ID 格式不正确") }

    private fun tenantJson(tenant: TenantRecord): JsonObject =
        JsonObject()
            .put("id", tenant.id.toString())
            .put("code", tenant.code)
            .put("name", tenant.name)
            .put("status", tenant.status)
            .put("databaseName", tenant.databaseName)
            .put("lastError", tenant.lastError)
            .put("version", tenant.version)

    private fun <T> Future<T>.mapTenantFailure(): Future<T> =
        recover { failure ->
            val mapped = when {
                failure is DocumentValidationException -> failure
                else -> tenantUniqueConstraintFailure(failure) ?: when {
                    failure.message?.startsWith("租户开通失败") == true ->
                        DocumentValidationException(failure.message ?: "租户开通失败", "status", "TENANT_PROVISION_FAILED")
                    failure is IllegalArgumentException ->
                        DocumentValidationException(failure.message ?: "租户请求无效", "tenant", "TENANT_BAD_REQUEST")
                    failure is IllegalStateException ->
                        DocumentValidationException(failure.message ?: "租户状态冲突", "status", "TENANT_STATE_CONFLICT")
                    else -> failure
                }
            }
            Future.failedFuture(mapped)
        }

    fun create(code: String, name: String, actorId: UUID): Future<TenantProvisioningResult> {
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
                INSERT INTO platform.tenant (id, tenant_code, tenant_name, status, database_name, created_by, modified_by)
                VALUES ($1, $2, $3, 'PENDING', $4, $5, $5)
                ON CONFLICT (tenant_code) DO NOTHING
                """.trimIndent(),
            ).execute(Tuple.of(id, normalizedCode, normalizedName, dbName, actorId)).compose { inserted ->
                if (inserted.rowCount() != 1) {
                    return@compose Future.failedFuture<TenantRecord>(
                        DocumentValidationException("租户编码已被使用", "tenant_code", "TENANT_CODE_CONFLICT"),
                    )
                }
                connection.preparedQuery(
                    """
                    SELECT id::text AS id, tenant_code AS code, tenant_name AS name, status, database_name, last_error, version
                    FROM platform.tenant
                    WHERE id = $1
                    """.trimIndent(),
                ).execute(Tuple.of(id)).map { rows ->
                    require(rows.size() == 1) { "租户注册失败" }
                    toTenantRecord(rows.first())
                }
            }
        }.compose<TenantProvisioningResult> { tenant: TenantRecord ->
            when (tenant.status) {
                "ACTIVE", "INACTIVE" -> Future.succeededFuture<TenantProvisioningResult>(
                    TenantProvisioningResult(tenant),
                )
                else -> provision(tenant, actorId)
            }
        }
    }

    fun retry(tenantId: UUID, actorId: UUID): Future<TenantProvisioningResult> =
        find(tenantId).compose { tenant ->
            if (tenant.status != "FAILED" && tenant.status != "PROVISIONING") {
                return@compose Future.failedFuture<TenantProvisioningResult>(
                    IllegalStateException("只有开通失败或开通租约过期的租户可以重试"),
                )
            }
            provision(tenant, actorId)
        }

    fun enable(tenantId: UUID, actorId: UUID): Future<TenantRecord> =
        changeStatus(tenantId, expected = "INACTIVE", target = "ACTIVE", actorId = actorId)

    fun disable(tenantId: UUID, actorId: UUID): Future<TenantRecord> =
        changeStatus(tenantId, expected = "ACTIVE", target = "INACTIVE", actorId = actorId)

    fun updateDetails(tenantId: UUID, code: String, name: String, expectedVersion: Long, actorId: UUID): Future<TenantRecord> {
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
                SET tenant_code = $1, tenant_name = $2, modified_at = clock_timestamp(),
                    modified_by = $5, version = version + 1
                WHERE id = $3 AND version = $4
                RETURNING id::text AS id, tenant_code AS code, tenant_name AS name, status, database_name, last_error, version
                """.trimIndent(),
            ).execute(Tuple.of(normalizedCode, normalizedName, tenantId, expectedVersion, actorId)).compose { rows ->
                if (rows.size() != 1) {
                    return@compose connection.preparedQuery(
                        "SELECT EXISTS (SELECT 1 FROM platform.tenant WHERE id = $1)",
                    ).execute(Tuple.of(tenantId)).compose { existing ->
                        val failure = if (existing.first().getBoolean(0)) {
                            DocumentValidationException("租户已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT")
                        } else {
                            DocumentValidationException("租户不存在", "id", "NOT_FOUND")
                        }
                        Future.failedFuture<TenantRecord>(failure)
                    }
                }
                val tenant = toTenantRecord(rows.first())
                connection.preparedQuery(
                    """
                    INSERT INTO audit.tenant_event (id, tenant_id, actor_admin_id, action, details)
                    VALUES ($1, $2, $3, 'TENANT_DETAILS_UPDATED', $4::jsonb)
                    """.trimIndent(),
                ).execute(Tuple.of(UUID.randomUUID(), tenantId, actorId, JsonObject().put("code", normalizedCode).put("name", normalizedName).encode()))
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
                tenantDatabaseProvisioner.withTransaction(databaseName) { connection ->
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
                    token
                }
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
            val tokenHash = sha256Hex(token)
            val blockingSupplier: () -> Unit = {
                // PBKDF2 属于 CPU 密集型工作，放在线程池执行，避免阻塞 Vert.x Event Loop。
                val passwordHash = hashPassword(password)
                tenantDatabaseProvisioner.withTransaction(databaseName) { connection ->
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
                }
                Unit
            }
            val blocking: Future<Unit> = vertx.executeBlocking(blockingSupplier, false)
            blocking.mapEmpty()
        }
    }

    private fun provision(tenant: TenantRecord, actorId: UUID): Future<TenantProvisioningResult> {
        val taskId = UUID.randomUUID()
        return claim(tenant.id, taskId, actorId).compose { claimed ->
            if (!claimed) {
                return@compose find(tenant.id).map { TenantProvisioningResult(it) }
            }
            val provisionSupplier: () -> String = { provisionDatabase(tenant) }
            val provisionFuture: Future<String> = vertx.executeBlocking(provisionSupplier, false)
            provisionFuture.compose { setupToken ->
                finishTask(taskId, tenant.id, true, null, actorId, "TENANT_PROVISIONED")
                    .map { tenantRecord ->
                        TenantProvisioningResult(tenantRecord, setupToken.takeIf { tenantRecord.status == "ACTIVE" })
                    }
            }.recover { failure ->
                val message = (failure.message ?: failure.javaClass.simpleName).take(2000)
                finishTask(taskId, tenant.id, false, message, actorId, "TENANT_PROVISION_FAILED")
                    .compose<TenantProvisioningResult> {
                        Future.failedFuture("租户开通失败：$message")
                    }
            }
        }
    }

    private fun provisionDatabase(tenant: TenantRecord): String {
        tenantDatabaseProvisioner.prepare(tenant.databaseName, tenant.id)
        val setupToken = randomToken()
        tenantDatabaseProvisioner.withTransaction(tenant.databaseName) { connection ->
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
        }
        return setupToken
    }

    private fun claim(tenantId: UUID, taskId: UUID, actorId: UUID): Future<Boolean> =
        controlDatabase.withTransaction<Boolean> { connection ->
            connection.preparedQuery(
                """
                UPDATE platform.tenant
                SET status = 'PROVISIONING',
                    provisioning_task_id = $2,
                    last_error = NULL,
                    provisioning_lease_until = clock_timestamp() + INTERVAL '30 minutes',
                    modified_at = clock_timestamp(),
                    modified_by = $3,
                    version = version + 1
                WHERE id = $1
                  AND (
                    status IN ('PENDING', 'FAILED')
                    OR (status = 'PROVISIONING' AND provisioning_lease_until < clock_timestamp())
                  )
                RETURNING id
                """.trimIndent(),
            ).execute(Tuple.of(tenantId, taskId, actorId)).compose { rows ->
                if (rows.size() != 1) {
                    Future.succeededFuture(false)
                } else {
                    connection.preparedQuery(
                        """
                        INSERT INTO platform.tenant_provisioning_task (id, tenant_id, status, attempt)
                        SELECT $1, $2, 'RUNNING',
                               COALESCE((SELECT MAX(attempt) + 1
                                         FROM platform.tenant_provisioning_task
                                         WHERE tenant_id = $2), 1)
                        """.trimIndent(),
                    ).execute(Tuple.of(taskId, tenantId)).map { true }
                }
            }
        }

    private fun finishTask(
        taskId: UUID,
        tenantId: UUID,
        success: Boolean,
        error: String?,
        actorId: UUID,
        action: String,
    ): Future<TenantRecord> =
        controlDatabase.withTransaction<TenantRecord> { connection ->
            val status = if (success) "ACTIVE" else "FAILED"
            val taskStatus = if (success) "SUCCEEDED" else "FAILED"
            connection.preparedQuery(
                """
                UPDATE platform.tenant
                SET status = $1,
                    last_error = $2,
                    provisioning_task_id = NULL,
                    provisioning_lease_until = NULL,
                    provisioned_at = CASE
                        WHEN $4 THEN clock_timestamp()
                        ELSE provisioned_at
                    END,
                    modified_at = clock_timestamp(),
                    modified_by = $5,
                    version = version + 1
                WHERE id = $3 AND provisioning_task_id = $6
                RETURNING id
                """.trimIndent(),
            ).execute(Tuple.of(status, error, tenantId, success, actorId, taskId)).compose { updated ->
                if (updated.size() == 1) {
                    connection.preparedQuery(
                        """
                        UPDATE platform.tenant_provisioning_task
                        SET status = $1, error_message = $2, completed_at = clock_timestamp()
                        WHERE id = $3 AND status = 'RUNNING'
                        """.trimIndent(),
                    ).execute(Tuple.of(taskStatus, error, taskId)).compose {
                        connection.preparedQuery(
                            """
                            INSERT INTO audit.tenant_event (id, tenant_id, actor_admin_id, action, details)
                            VALUES ($1, $2, $3, $4, $5::jsonb)
                            """.trimIndent(),
                        ).execute(
                            Tuple.of(
                                UUID.randomUUID(),
                                tenantId,
                                actorId,
                                action,
                                JsonObject().put("error", error).put("taskId", taskId.toString()).encode(),
                            ),
                        )
                    }
                } else {
                    connection.preparedQuery(
                        """
                        UPDATE platform.tenant_provisioning_task
                        SET status = 'FAILED',
                            error_message = 'Provisioning lease was superseded by a newer task',
                            completed_at = clock_timestamp()
                        WHERE id = $1 AND status = 'RUNNING'
                        """.trimIndent(),
                    ).execute(Tuple.of(taskId)).mapEmpty()
                }
            }
            }.compose {
                connection.preparedQuery(
                    """
                    SELECT id::text AS id, tenant_code AS code, tenant_name AS name, status, database_name, last_error, version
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
        actorId: UUID,
    ): Future<TenantRecord> =
        controlDatabase.withTransaction<TenantRecord> { connection ->
            connection.preparedQuery(
                """
                UPDATE platform.tenant
                SET status = $1, modified_at = clock_timestamp(),
                    modified_by = $4, version = version + 1
                WHERE id = $2 AND status = $3
                RETURNING id::text AS id, tenant_code AS code, tenant_name AS name, status, database_name, last_error, version
                """.trimIndent(),
            ).execute(Tuple.of(target, tenantId, expected, actorId)).compose { rows ->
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
                ).execute(Tuple.of(UUID.randomUUID(), tenantId, actorId, "TENANT_$target"))
                    .map { tenant }
            }
        }

    private fun find(tenantId: UUID): Future<TenantRecord> =
        controlDatabase.preparedQuery(
            """
            SELECT id::text AS id, tenant_code AS code, tenant_name AS name, status, database_name, last_error, version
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
            WHERE tenant_code = $1 AND status = 'ACTIVE'
            """.trimIndent(),
        ).execute(Tuple.of(code)).map { rows ->
            require(rows.size() == 1) { "租户不存在或已停用" }
            rows.first().getString("database_name")
        }

    private fun toTenantRecord(row: Row): TenantRecord =
        TenantRecord(
            UUID.fromString(row.getString("id")),
            row.getString("code"),
            row.getString("name"),
            row.getString("status"),
            row.getString("database_name"),
            row.getString("last_error"),
            row.getLong("version"),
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
