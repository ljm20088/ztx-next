package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.SqlClient
import io.vertx.sqlclient.SqlConnection
import io.vertx.sqlclient.Tuple

/** SQL 表名只能由代码中的固定作用域选择，绝不接受请求数据拼接。 */
internal enum class AuthLoginAttemptScope(val tableName: String) {
    PLATFORM("iam.platform_login_attempt"),
    TENANT("iam.tenant_login_attempt"),
}

/** 平台与租户登录共用相同的原子失败计数、锁定窗口和成功重置策略。 */
internal object AuthLoginAttempts {
    fun ensure(pool: Pool, scope: AuthLoginAttemptScope, keyHash: String): Future<Void> =
        pool.preparedQuery(
            """
            INSERT INTO ${scope.tableName} (key_hash)
            VALUES ($1)
            ON CONFLICT (key_hash) DO NOTHING
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()

    fun isLocked(
        client: SqlClient,
        scope: AuthLoginAttemptScope,
        keyHash: String,
        forUpdate: Boolean = false,
    ): Future<Boolean> {
        val lockClause = if (forUpdate) " FOR UPDATE" else ""
        return client.preparedQuery(
            """
            SELECT COALESCE(locked_until > clock_timestamp(), FALSE) AS locked
            FROM ${scope.tableName}
            WHERE key_hash = $1$lockClause
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).map { rows ->
            rows.firstOrNull()?.getBoolean("locked") == true
        }
    }

    fun recordFailure(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
    ): Future<Void> =
        connection.preparedQuery(
            """
            INSERT INTO ${scope.tableName} (key_hash, failed_count)
            VALUES ($1, 1)
            ON CONFLICT (key_hash) DO UPDATE SET
                failed_count = CASE
                    WHEN ${scope.tableName}.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN 1 ELSE ${scope.tableName}.failed_count + 1 END,
                window_started_at = CASE
                    WHEN ${scope.tableName}.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN clock_timestamp() ELSE ${scope.tableName}.window_started_at END,
                locked_until = CASE
                    WHEN (CASE
                        WHEN ${scope.tableName}.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                        THEN 1 ELSE ${scope.tableName}.failed_count + 1 END) >= 5
                    THEN clock_timestamp() + INTERVAL '15 minutes' ELSE NULL END,
                updated_at = clock_timestamp()
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()

    fun reset(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
    ): Future<Void> =
        connection.preparedQuery(
            """
            UPDATE ${scope.tableName}
            SET failed_count = 0, window_started_at = clock_timestamp(),
                locked_until = NULL, updated_at = clock_timestamp()
            WHERE key_hash = $1
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()
}
