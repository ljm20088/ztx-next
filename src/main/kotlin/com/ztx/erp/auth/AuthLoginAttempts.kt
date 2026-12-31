package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.SqlClient
import io.vertx.sqlclient.SqlConnection
import io.vertx.sqlclient.Tuple
import java.util.UUID

/** SQL 表名只能由代码中的固定作用域选择，绝不接受请求数据拼接。 */
internal enum class AuthLoginAttemptScope(val tableName: String, val reservationTable: String) {
    PLATFORM("iam.platform_login_attempt", "iam.platform_login_reservation"),
    TENANT("iam.tenant_login_attempt", "iam.tenant_login_reservation"),
}

/**
 * 平台与租户登录共用请求级预留。
 * 每次 PBKDF2 前创建有期限的唯一令牌；进程退出后，过期预留可被后续请求回收。
 */
internal object AuthLoginAttempts {
    const val MAX_ATTEMPTS = 5
    private const val RESERVATION_TTL = "5 minutes"

    fun ensure(pool: Pool, scope: AuthLoginAttemptScope, keyHash: String): Future<Void> =
        pool.preparedQuery(
            """
            INSERT INTO ${scope.tableName} (key_hash)
            VALUES ($1)
            ON CONFLICT (key_hash) DO NOTHING
            """.trimIndent(),
        ).execute(Tuple.of(keyHash)).mapEmpty()

    /**
     * 锁定账号尝试行，在同一事务内清理过期令牌、检查额度并创建新令牌。
     * 返回 null 表示额度耗尽或仍处于锁定期。
     */
    fun reserve(pool: Pool, scope: AuthLoginAttemptScope, keyHash: String): Future<UUID?> =
        pool.withTransaction<UUID?> { connection ->
            connection.preparedQuery(
                """
                SELECT failed_count, window_started_at, locked_until
                FROM ${scope.tableName}
                WHERE key_hash = $1
                FOR UPDATE
                """.trimIndent(),
            ).execute(Tuple.of(keyHash)).compose { rows ->
                val attempt = rows.firstOrNull()
                    ?: return@compose Future.failedFuture<UUID?>(IllegalStateException("登录尝试记录不存在"))
                connection.preparedQuery(
                    "DELETE FROM ${scope.reservationTable} WHERE key_hash = $1 AND expires_at <= clock_timestamp()",
                ).execute(Tuple.of(keyHash)).compose {
                    val expired = attempt.getOffsetDateTime("window_started_at")
                        .isBefore(java.time.OffsetDateTime.now().minusMinutes(15))
                    val resetWindow: Future<Void> = if (expired) {
                        connection.preparedQuery(
                            """
                            UPDATE ${scope.tableName}
                            SET failed_count = 0, window_started_at = clock_timestamp(),
                                locked_until = NULL, updated_at = clock_timestamp()
                            WHERE key_hash = $1
                            """.trimIndent(),
                        ).execute(Tuple.of(keyHash)).mapEmpty()
                    } else Future.succeededFuture()
                    resetWindow.compose {
                        connection.preparedQuery(
                            """
                            SELECT
                                CASE WHEN $2 THEN 0 ELSE $3 END AS failed_count,
                                COALESCE($4 > clock_timestamp(), FALSE) AS locked
                            """.trimIndent(),
                        ).execute(
                            Tuple.of(
                                keyHash,
                                expired,
                                attempt.getInteger("failed_count"),
                                if (expired) null else attempt.getOffsetDateTime("locked_until"),
                            ),
                        ).compose { stateRows ->
                            val state = stateRows.first()
                            if (state.getBoolean("locked")) {
                                Future.succeededFuture<UUID?>(null)
                            } else {
                                connection.preparedQuery(
                                    "SELECT count(*) AS total FROM ${scope.reservationTable} WHERE key_hash = $1",
                                ).execute(Tuple.of(keyHash)).compose { activeRows ->
                                    val active = activeRows.first().getLong("total")
                                    if (state.getInteger("failed_count") + active >= MAX_ATTEMPTS) {
                                        Future.succeededFuture<UUID?>(null)
                                    } else {
                                        val token = UUID.randomUUID()
                                        connection.preparedQuery(
                                            """
                                            INSERT INTO ${scope.reservationTable} (reservation_id, key_hash, expires_at)
                                            VALUES ($1, $2, clock_timestamp() + INTERVAL '$RESERVATION_TTL')
                                            """.trimIndent(),
                                        ).execute(Tuple.of(token, keyHash)).map(token)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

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

    /** 只有仍有效且属于当前请求的令牌才能记失败并消耗额度。 */
    fun recordFailure(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
        reservationId: UUID,
    ): Future<Void> =
        connection.preparedQuery(
            """
            DELETE FROM ${scope.reservationTable}
            WHERE reservation_id = $1 AND key_hash = $2 AND expires_at > clock_timestamp()
            RETURNING reservation_id
            """.trimIndent(),
        ).execute(Tuple.of(reservationId, keyHash)).compose { deleted ->
            if (deleted.rowCount() == 0) Future.succeededFuture()
            else connection.preparedQuery(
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
                    updated_at = clock_timestamp()
                WHERE key_hash = $1
                """.trimIndent(),
            ).execute(Tuple.of(keyHash, MAX_ATTEMPTS)).mapEmpty()
        }

    /** 成功只清除当前请求的预留；不会误释放其他并发请求。 */
    fun reset(
        connection: SqlConnection,
        scope: AuthLoginAttemptScope,
        keyHash: String,
        reservationId: UUID,
    ): Future<Void> =
        connection.preparedQuery(
            """
            DELETE FROM ${scope.reservationTable}
            WHERE reservation_id = $1 AND key_hash = $2
            RETURNING reservation_id
            """.trimIndent(),
        ).execute(Tuple.of(reservationId, keyHash)).compose { deleted ->
            if (deleted.rowCount() == 0) Future.succeededFuture()
            else connection.preparedQuery(
                """
                UPDATE ${scope.tableName}
                SET failed_count = 0, window_started_at = clock_timestamp(),
                    locked_until = NULL, updated_at = clock_timestamp()
                WHERE key_hash = $1
                """.trimIndent(),
            ).execute(Tuple.of(keyHash)).mapEmpty()
        }

    /** 基础设施异常只释放当前令牌；重复释放是无副作用的。 */
    fun release(
        pool: Pool,
        scope: AuthLoginAttemptScope,
        keyHash: String,
        reservationId: UUID,
    ): Future<Void> =
        pool.preparedQuery(
            "DELETE FROM ${scope.reservationTable} WHERE reservation_id = $1 AND key_hash = $2",
        ).execute(Tuple.of(reservationId, keyHash)).mapEmpty()
}
