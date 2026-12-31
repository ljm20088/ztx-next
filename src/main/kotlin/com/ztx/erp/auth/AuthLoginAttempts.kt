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

/**
 * 平台与租户登录共用原子尝试预留。
 * PBKDF2 前只执行短 SQL 更新，不在密码计算期间持有连接或行锁。
 */
internal object AuthLoginAttempts {
    const val MAX_ATTEMPTS = 5

    fun ensure(pool: Pool, scope: AuthLoginAttemptScope, keyHash: String): Future<Void> =
        pool.preparedQuery(
            """
            INSERT INTO ${scope.tableName} (key_hash)
            VALUES ($1)
            ON CONFLICT (key_hash) DO NOTHING
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()

    /**
     * 在密码验证前原子预留一个额度。失败计数与在途数之和达到阈值后，
     * 新请求无法进入 PBKDF2；窗口过期时旧失败计数和锁定状态同时重置。
     */
    fun reserve(pool: Pool, scope: AuthLoginAttemptScope, keyHash: String): Future<Boolean> =
        pool.preparedQuery(
            """
            UPDATE ${scope.tableName}
            SET failed_count = CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes' THEN 0
                    ELSE failed_count
                END,
                window_started_at = CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN clock_timestamp() ELSE window_started_at END,
                locked_until = CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN NULL ELSE locked_until END,
                in_flight_count = in_flight_count + 1,
                updated_at = clock_timestamp()
            WHERE key_hash = $1
              AND COALESCE(locked_until > clock_timestamp(), FALSE) = FALSE
              AND (CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes' THEN 0
                    ELSE failed_count
                  END) + in_flight_count < $2
            RETURNING key_hash
            """.trimIndent(),
        ).execute(Tuple.of(keyHash, MAX_ATTEMPTS)).map { rows -> rows.rowCount() == 1 }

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

    /** 验证失败：释放预留额度，并原子增加失败计数。 */
    fun recordFailure(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
    ): Future<Void> =
        connection.preparedQuery(
            """
            UPDATE ${scope.tableName}
            SET failed_count = CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes' THEN 1
                    ELSE failed_count + 1
                END,
                window_started_at = CASE
                    WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN clock_timestamp() ELSE window_started_at END,
                locked_until = CASE
                    WHEN (CASE
                        WHEN window_started_at < clock_timestamp() - INTERVAL '15 minutes' THEN 1
                        ELSE failed_count + 1
                    END) >= $2
                    THEN clock_timestamp() + INTERVAL '15 minutes' ELSE NULL END,
                in_flight_count = GREATEST(in_flight_count - 1, 0),
                updated_at = clock_timestamp()
            WHERE key_hash = $1
            """.trimIndent(),
        ).execute(Tuple.of(keyHash, MAX_ATTEMPTS)).mapEmpty()

    /** 验证成功：释放预留额度并清零当前组合的失败窗口。 */
    fun reset(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
    ): Future<Void> =
        connection.preparedQuery(
            """
            UPDATE ${scope.tableName}
            SET failed_count = 0, window_started_at = clock_timestamp(),
                locked_until = NULL,
                in_flight_count = GREATEST(in_flight_count - 1, 0),
                updated_at = clock_timestamp()
            WHERE key_hash = $1
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()

    /** 请求在验证完成前发生基础设施错误时，只释放预留，不记为密码失败。 */
    fun release(
        pool: Pool,
        scope: AuthLoginAttemptScope,
        keyHash: String,
    ): Future<Void> =
        pool.preparedQuery(
            """
            UPDATE ${scope.tableName}
            SET in_flight_count = GREATEST(in_flight_count - 1, 0),
                updated_at = clock_timestamp()
            WHERE key_hash = $1
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()
}
