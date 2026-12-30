package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.pgclient.data.Inet
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.SqlConnection
import io.vertx.sqlclient.Tuple
import java.net.InetAddress
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.Base64
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

data class PlatformAdmin(val id: UUID, val username: String, val mfaEnabled: Boolean)
data class PlatformLogin(val sessionToken: String, val admin: PlatformAdmin)
data class MfaEnrollment(val secret: String, val otpauthUri: String)

class PlatformAuthenticationException : RuntimeException("账号、密码或动态验证码不正确")
internal class PlatformSessionExpiredException : RuntimeException("平台会话已失效，请重新登录")

internal class PlatformLoginLockedException : RuntimeException("登录尝试次数过多，请 15 分钟后重试")

private data class LoginOutcome(val login: PlatformLogin?, val failure: Throwable? = null)

private data class LoginVerification(val passwordMatches: Boolean, val totpCounter: Long?) {
    fun authenticated(mfaEnabled: Boolean): Boolean = passwordMatches && (!mfaEnabled || totpCounter != null)
}

internal fun matchingTotpCounter(secret: String, code: String, nowEpochSeconds: Long): Long? {
    if (!code.matches(Regex("[0-9]{6}"))) return null
    val currentCounter = nowEpochSeconds / 30
    return (1L downTo -1L).firstOrNull { window ->
        val candidate = currentCounter + window
        MessageDigest.isEqual(
            totpCodeForCounter(secret, candidate).toByteArray(StandardCharsets.US_ASCII),
            code.toByteArray(StandardCharsets.US_ASCII),
        )
    }?.let { currentCounter + it }
}

private fun totpCodeForCounter(secret: String, counter: Long): String {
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
    value.uppercase().filterNot { it == '=' || it == ' ' }.forEach { character ->
        val digit = alphabet.indexOf(character)
        require(digit >= 0) { "MFA 密钥格式无效" }
        buffer = (buffer shl 5) or digit
        bits += 5
        if (bits >= 8) {
            result += ((buffer shr (bits - 8)) and 0xff).toByte()
            bits -= 8
        }
    }
    return result.toByteArray()
}

/** 平台身份和会话只使用独立控制面数据库，不读取业务数据库中的租户数据。 */
internal class PlatformAuthService(
    private val vertx: Vertx,
    private val database: Pool,
    private val mfaEncryptionKey: String,
    private val credentials: CredentialHasher = CredentialHasher(),
) {
    fun initializationStatus(): Future<Boolean> =
        database.preparedQuery("SELECT EXISTS (SELECT 1 FROM iam.platform_admin) AS initialized")
            .execute()
            .map { rows -> rows.first().getBoolean("initialized") }

    fun mfaEnabled(): Future<Boolean> =
        database.preparedQuery(
            "SELECT COALESCE((SELECT mfa_enabled FROM iam.platform_admin LIMIT 1), FALSE) AS enabled",
        ).execute().map { rows -> rows.first().getBoolean("enabled") }

    fun initialize(
        username: String,
        password: String,
        ip: String?,
        userAgent: String?,
    ): Future<PlatformLogin> {
        if (!username.matches(Regex("[A-Za-z0-9._-]{3,80}"))) {
            return Future.failedFuture(IllegalArgumentException("管理员账号格式不正确"))
        }
        if (!validPassword(password)) {
            return Future.failedFuture(IllegalArgumentException("密码至少 8 位，且必须同时包含字母和数字"))
        }
        return offload { hashPassword(password) }.compose { passwordHash ->
            database.withTransaction<PlatformLogin> { connection ->
                connection.preparedQuery("SELECT pg_advisory_xact_lock(724193810233)")
                .execute()
                .compose {
                    connection.preparedQuery("SELECT count(*) AS total FROM iam.platform_admin")
                        .execute()
                        .compose { rows ->
                            if (rows.first().getLong("total") > 0L) {
                                Future.failedFuture("平台管理员已初始化")
                            } else {
                                val admin = PlatformAdmin(UUID.randomUUID(), username, false)
                                connection.preparedQuery(
                                    "INSERT INTO iam.platform_admin (id, username, password_hash) VALUES ($1, $2, $3)",
                                ).execute(Tuple.of(admin.id, admin.username, passwordHash))
                                    .compose {
                                        issueSession(connection, admin, userAgent, ip, "ADMIN_INITIALIZED")
                                    }
                            }
                        }
                }
            }
        }
    }

    fun login(
        username: String,
        password: String,
        totp: String?,
        ip: String?,
        userAgent: String?,
    ): Future<PlatformLogin> {
        val normalizedUsername = username.trim()
        val attemptKey = sha256Hex("${ip ?: "unknown"}|${normalizedUsername.lowercase()}")
        return database.preparedQuery(
            """
            INSERT INTO iam.platform_login_attempt (key_hash)
            VALUES ($1)
            ON CONFLICT (key_hash) DO NOTHING
            """.trimIndent(),
        ).execute(Tuple.of(attemptKey)).compose {
            database.preparedQuery(
                "SELECT COALESCE(locked_until > clock_timestamp(), FALSE) AS locked FROM iam.platform_login_attempt WHERE key_hash = $1",
            ).execute(Tuple.of(attemptKey))
        }.compose { attempts ->
            val locked = attempts.first().getBoolean("locked")
            if (locked) {
                Future.failedFuture<LoginOutcome>(PlatformLoginLockedException())
            } else {
                database.preparedQuery(
                    """
                    SELECT id, username, password_hash, mfa_secret_ciphertext, mfa_enabled
                    FROM iam.platform_admin
                    WHERE lower(username) = lower($1) AND disabled_at IS NULL
                    """.trimIndent(),
                ).execute(Tuple.of(normalizedUsername)).compose { rows ->
                    val row = rows.firstOrNull()
                    val adminId: UUID? = row?.getUUID("id")
                    val adminUsername: String? = row?.getString("username")
                    val passwordHash: String? = row?.getString("password_hash")
                    val mfaEnabled = row?.getBoolean("mfa_enabled") == true
                    val encryptedSecret: String? = row?.getString("mfa_secret_ciphertext")
                    offload {
                        val passwordMatches = verifyPassword(password, passwordHash) && adminId != null
                        val secret = if (mfaEnabled) {
                            encryptedSecret?.takeIf { it.isNotBlank() }?.let { ciphertext ->
                                runCatching { decrypt(ciphertext) }.getOrNull()
                            }
                        } else null
                        val matchedCounter = if (mfaEnabled && secret != null && totp != null) {
                            matchingTotpCounter(secret, totp, Instant.now().epochSecond)
                        } else null
                        LoginVerification(passwordMatches, matchedCounter)
                    }.compose<LoginOutcome> { verification ->
                        database.withTransaction<LoginOutcome> { connection ->
                            if (!verification.authenticated(mfaEnabled)) {
                                recordLoginFailure(connection, attemptKey).compose {
                                    val event = if (adminId != null && mfaEnabled) "MFA_LOGIN" else "LOGIN"
                                    recordAudit(connection, adminId, event, "FAILURE", ip)
                                }.map { LoginOutcome(null) }
                            } else {
                                connection.preparedQuery(
                                    """
                                    SELECT COALESCE(locked_until > clock_timestamp(), FALSE) AS locked
                                    FROM iam.platform_login_attempt
                                    WHERE key_hash = $1
                                    FOR UPDATE
                                    """.trimIndent(),
                                ).execute(Tuple.of(attemptKey)).compose { attempts ->
                                    if (attempts.first().getBoolean("locked")) {
                                        recordAudit(connection, adminId, if (mfaEnabled) "MFA_LOGIN" else "LOGIN", "DENIED", ip)
                                            .map { LoginOutcome(null, PlatformLoginLockedException()) }
                                    } else {
                                        connection.preparedQuery(
                                            """
                                            SELECT mfa_enabled
                                            FROM iam.platform_admin
                                            WHERE id = $1 AND disabled_at IS NULL AND password_hash = $2
                                            FOR UPDATE
                                            """.trimIndent(),
                                        ).execute(Tuple.of(requireNotNull(adminId), requireNotNull(passwordHash))).compose { currentAdmins ->
                                            val currentAdmin = currentAdmins.firstOrNull()
                                            if (currentAdmin == null || currentAdmin.getBoolean("mfa_enabled") != mfaEnabled) {
                                                recordLoginFailure(connection, attemptKey).compose {
                                                    recordAudit(connection, adminId, if (mfaEnabled) "MFA_LOGIN" else "LOGIN", "FAILURE", ip)
                                                }.map { LoginOutcome(null) }
                                            } else {
                                                val admin = PlatformAdmin(
                                                    requireNotNull(adminId),
                                                    requireNotNull(adminUsername),
                                                    mfaEnabled,
                                                )
                                                val consumeTotpCounter: Future<Boolean> = if (mfaEnabled) {
                                            connection.preparedQuery(
                                                """
                                                UPDATE iam.platform_admin
                                                SET mfa_last_counter = $2
                                                WHERE id = $1 AND mfa_enabled = TRUE
                                                  AND (mfa_last_counter IS NULL OR mfa_last_counter < $2)
                                                """.trimIndent(),
                                            ).execute(Tuple.of(admin.id, requireNotNull(verification.totpCounter)))
                                                .map { updated -> updated.rowCount() == 1 }
                                        } else Future.succeededFuture(true)
                                                consumeTotpCounter.compose { counterAccepted ->
                                                    if (!counterAccepted) {
                                                        recordLoginFailure(connection, attemptKey).compose {
                                                            recordAudit(connection, admin.id, "MFA_LOGIN", "FAILURE", ip)
                                                        }.map { LoginOutcome(null) }
                                                    } else {
                                                        connection.preparedQuery(
                                                            """
                                                            UPDATE iam.platform_login_attempt
                                                            SET failed_count = 0, window_started_at = clock_timestamp(),
                                                                locked_until = NULL, updated_at = clock_timestamp()
                                                            WHERE key_hash = $1
                                                            """.trimIndent(),
                                                        ).execute(Tuple.of(attemptKey)).compose {
                                                            connection.preparedQuery(
                                                                "UPDATE iam.platform_admin SET last_login_at = clock_timestamp() WHERE id = $1",
                                                            ).execute(Tuple.of(admin.id))
                                                        }.compose {
                                                            issueSession(connection, admin, userAgent, ip, "LOGIN")
                                                        }.map { login -> LoginOutcome(login) }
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
        }.compose<PlatformLogin> { outcome ->
            when {
                outcome.login != null -> Future.succeededFuture(outcome.login)
                outcome.failure != null -> Future.failedFuture(outcome.failure)
                else -> Future.failedFuture(PlatformAuthenticationException())
            }
        }
    }

    fun authenticate(rawToken: String): Future<PlatformAdmin?> {
        if (rawToken.isBlank()) return Future.succeededFuture(null)
        return database.preparedQuery(
            """
            SELECT admin.id, admin.username, admin.mfa_enabled
            FROM iam.platform_admin_session session
            JOIN iam.platform_admin admin ON admin.id = session.admin_id
            WHERE session.token_hash = $1
              AND session.revoked_at IS NULL
              AND session.expires_at > clock_timestamp()
              AND admin.disabled_at IS NULL
            """.trimIndent(),
        ).execute(Tuple.of(credentials.hashSessionToken(rawToken)))
            .map { rows ->
                rows.firstOrNull()?.let { row ->
                    PlatformAdmin(row.getUUID("id"), row.getString("username"), row.getBoolean("mfa_enabled"))
                }
            }
    }

    fun logout(rawToken: String, ip: String?): Future<Void> =
        database.withTransaction<Void> { connection ->
            connection.preparedQuery(
                """
                UPDATE iam.platform_admin_session
                SET revoked_at = clock_timestamp()
                WHERE token_hash = $1 AND revoked_at IS NULL
                RETURNING admin_id
                """.trimIndent(),
            ).execute(Tuple.of(credentials.hashSessionToken(rawToken))).compose { rows ->
                val adminId = rows.firstOrNull()?.getUUID("admin_id")
                if (adminId == null) Future.succeededFuture()
                else recordAudit(connection, adminId, "LOGOUT", "SUCCESS", ip)
            }
        }

    fun changePassword(
        admin: PlatformAdmin,
        oldPassword: String,
        newPassword: String,
        currentToken: String,
        ip: String?,
    ): Future<Void> {
        if (!validPassword(newPassword)) {
            return Future.failedFuture(IllegalArgumentException("新密码至少 8 位，且必须同时包含字母和数字"))
        }
        return database.preparedQuery(
            "SELECT password_hash FROM iam.platform_admin WHERE id = $1 AND disabled_at IS NULL",
        ).execute(Tuple.of(admin.id)).compose { rows ->
            val currentHash = rows.firstOrNull()?.getString("password_hash")
            if (currentHash == null) {
                Future.failedFuture<Void>(IllegalArgumentException("当前密码不正确"))
            } else {
                offload {
                    val oldMatches = verifyPassword(oldPassword, currentHash)
                    val samePassword = oldMatches && verifyPassword(newPassword, currentHash)
                    val newHash = if (oldMatches && !samePassword) hashPassword(newPassword) else null
                    Triple(oldMatches, samePassword, newHash)
                }.compose<Void> { (oldMatches, samePassword, newHash) ->
                    when {
                        !oldMatches -> Future.failedFuture<Void>(IllegalArgumentException("当前密码不正确"))
                        samePassword -> Future.failedFuture<Void>(IllegalArgumentException("新密码不能与当前密码相同"))
                        else -> database.withTransaction<Void> { connection ->
                            connection.preparedQuery(
                                """
                                SELECT id
                                FROM iam.platform_admin_session
                                WHERE admin_id = $1
                                  AND token_hash = $2
                                  AND revoked_at IS NULL
                                  AND expires_at > clock_timestamp()
                                FOR UPDATE
                                """.trimIndent(),
                            ).execute(Tuple.of(admin.id, credentials.hashSessionToken(currentToken))).compose { sessions ->
                                if (sessions.firstOrNull() == null) {
                                    Future.failedFuture<Void>(PlatformSessionExpiredException())
                                } else {
                                    connection.preparedQuery(
                                        """
                                        UPDATE iam.platform_admin
                                        SET password_hash = $2, updated_at = clock_timestamp()
                                        WHERE id = $1 AND disabled_at IS NULL AND password_hash = $3
                                        """.trimIndent(),
                                    ).execute(Tuple.of(admin.id, newHash, currentHash)).compose { updated ->
                                        if (updated.rowCount() == 0) {
                                            Future.failedFuture("管理员密码已变更，请重新登录")
                                        } else {
                                            connection.preparedQuery(
                                                """
                                                UPDATE iam.platform_admin_session
                                                SET revoked_at = clock_timestamp()
                                                WHERE admin_id = $1 AND token_hash <> $2 AND revoked_at IS NULL
                                                """.trimIndent(),
                                            ).execute(Tuple.of(admin.id, credentials.hashSessionToken(currentToken))).compose {
                                                recordAudit(connection, admin.id, "PASSWORD_CHANGED", "SUCCESS", ip)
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

    fun enrollMfa(admin: PlatformAdmin): Future<MfaEnrollment> {
        if (admin.mfaEnabled) return Future.failedFuture("多因素认证已经启用")
        val encryptedSecret = runCatching { encrypt(base32(randomBytes(20))) }
            .getOrElse { return Future.failedFuture(it) }
        val secret = runCatching { decrypt(encryptedSecret) }
            .getOrElse { return Future.failedFuture(it) }
        return database.withTransaction<MfaEnrollment> { connection ->
            connection.preparedQuery(
                """
                UPDATE iam.platform_admin
                SET mfa_secret_ciphertext = $2, mfa_enabled = FALSE, mfa_last_counter = NULL, updated_at = clock_timestamp()
                WHERE id = $1 AND disabled_at IS NULL AND mfa_enabled = FALSE
                """.trimIndent(),
            ).execute(Tuple.of(admin.id, encryptedSecret)).compose { updated ->
                if (updated.rowCount() == 0) {
                    Future.failedFuture("管理员状态已变化，请重新加载后重试")
                } else {
                    recordAudit(connection, admin.id, "MFA_ENROLLMENT_STARTED", "SUCCESS", null).map {
                        val label = URLEncoder.encode("ZTX:${admin.username}", StandardCharsets.UTF_8)
                        MfaEnrollment(
                            secret,
                            "otpauth://totp/$label?secret=$secret&issuer=ZTX&algorithm=SHA1&digits=6&period=30",
                        )
                    }
                }
            }
        }
    }

    fun enableMfa(admin: PlatformAdmin, code: String, ip: String?): Future<Void> =
        database.withTransaction<Boolean> { connection ->
            connection.preparedQuery(
                "SELECT mfa_secret_ciphertext FROM iam.platform_admin WHERE id = $1 AND disabled_at IS NULL",
            ).execute(Tuple.of(admin.id)).compose { rows ->
                val ciphertext = rows.firstOrNull()?.getString("mfa_secret_ciphertext")
                val secret = ciphertext?.takeIf { it.isNotBlank() }?.let {
                    runCatching { decrypt(it) }.getOrNull()
                }
                val matchedCounter = secret?.let { matchingTotpCounter(it, code, Instant.now().epochSecond) }
                if (ciphertext == null || matchedCounter == null) {
                    recordAudit(connection, admin.id, "MFA_ENABLED", "FAILURE", ip).map { false }
                } else {
                    connection.preparedQuery(
                        """
                        UPDATE iam.platform_admin
                        SET mfa_enabled = TRUE, mfa_last_counter = $2, updated_at = clock_timestamp()
                        WHERE id = $1 AND disabled_at IS NULL AND mfa_enabled = FALSE AND mfa_secret_ciphertext = $3
                        """.trimIndent(),
                    ).execute(Tuple.of(admin.id, matchedCounter, ciphertext)).compose { updated ->
                        if (updated.rowCount() == 0) {
                            recordAudit(connection, admin.id, "MFA_ENABLED", "FAILURE", ip).map { false }
                        } else {
                            recordAudit(connection, admin.id, "MFA_ENABLED", "SUCCESS", ip).map { true }
                        }
                    }
                }
            }
        }.compose<Void> { enabled: Boolean ->
            if (enabled) Future.succeededFuture<Void>()
            else Future.failedFuture<Void>("动态验证码不正确")
        }

    fun recentAuditEvents(limit: Int = 100): Future<JsonArray> =
        database.preparedQuery(
            """
            SELECT event.id::text AS id, event.event_type, event.outcome,
                   host(event.source_ip) AS source_ip, event.occurred_at,
                   admin.username AS admin_username,
                   NULL::varchar AS tenant_code, NULL::varchar AS tenant_name
            FROM audit.platform_security_event event
            LEFT JOIN iam.platform_admin admin ON admin.id = event.admin_id
            UNION ALL
            SELECT event.id::text AS id, event.action AS event_type,
                   CASE WHEN event.action LIKE '%FAILED%' THEN 'FAILURE' ELSE 'SUCCESS' END AS outcome,
                   NULL::text AS source_ip, event.occurred_at,
                   admin.username AS admin_username, tenant.tenant_code AS tenant_code,
                   tenant.tenant_name AS tenant_name
            FROM audit.tenant_event event
            JOIN iam.platform_admin admin ON admin.id = event.actor_admin_id
            JOIN platform.tenant tenant ON tenant.id = event.tenant_id
            ORDER BY occurred_at DESC
            LIMIT $1
            """.trimIndent(),
        ).execute(Tuple.of(limit.coerceIn(1, 200))).map { rows ->
            JsonArray(rows.map { row ->
                JsonObject()
                    .put("id", row.getString("id"))
                    .put("eventType", row.getString("event_type"))
                    .put("outcome", row.getString("outcome"))
                    .put("sourceIp", row.getString("source_ip"))
                    .put("adminUsername", row.getString("admin_username"))
                    .put("tenantCode", row.getString("tenant_code"))
                    .put("tenantName", row.getString("tenant_name"))
                    .put("occurredAt", row.getOffsetDateTime("occurred_at").toString())
            })
        }

    fun workerInstances(): Future<JsonArray> = Future.succeededFuture(JsonArray())

    private fun issueSession(
        connection: SqlConnection,
        admin: PlatformAdmin,
        userAgent: String?,
        ip: String?,
        auditEvent: String,
    ): Future<PlatformLogin> {
        val token = credentials.issueSessionToken()
        return connection.preparedQuery(
            """
            INSERT INTO iam.platform_admin_session
                (id, admin_id, token_hash, expires_at, user_agent, ip_address)
            VALUES ($1, $2, $3, clock_timestamp() + INTERVAL '8 hours', $4, $5::inet)
            """.trimIndent(),
        ).execute(
            Tuple.of(
                UUID.randomUUID(),
                admin.id,
                token.tokenHash,
                userAgent?.take(512),
                postgresInet(ip),
            ),
        ).compose {
            recordAudit(connection, admin.id, auditEvent, "SUCCESS", ip)
        }.map {
            PlatformLogin(token.rawToken, admin)
        }
    }

    private fun recordLoginFailure(connection: SqlConnection, key: String): Future<Void> =
        connection.preparedQuery(
            """
            INSERT INTO iam.platform_login_attempt (key_hash, failed_count)
            VALUES ($1, 1)
            ON CONFLICT (key_hash) DO UPDATE SET
                failed_count = CASE
                    WHEN iam.platform_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN 1 ELSE iam.platform_login_attempt.failed_count + 1 END,
                window_started_at = CASE
                    WHEN iam.platform_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                    THEN clock_timestamp() ELSE iam.platform_login_attempt.window_started_at END,
                locked_until = CASE
                    WHEN (CASE
                        WHEN iam.platform_login_attempt.window_started_at < clock_timestamp() - INTERVAL '15 minutes'
                        THEN 1 ELSE iam.platform_login_attempt.failed_count + 1 END) >= 5
                    THEN clock_timestamp() + INTERVAL '15 minutes' ELSE NULL END,
                updated_at = clock_timestamp()
            """.trimIndent(),
        ).execute(Tuple.of(key)).mapEmpty()

    private fun recordAudit(
        connection: SqlConnection,
        adminId: UUID?,
        event: String,
        outcome: String,
        ip: String?,
    ): Future<Void> =
        connection.preparedQuery(
            """
            INSERT INTO audit.platform_security_event
                (id, admin_id, event_type, outcome, source_ip)
            VALUES ($1, $2, $3, $4, $5::inet)
            """.trimIndent(),
        ).execute(Tuple.of(UUID.randomUUID(), adminId, event, outcome, postgresInet(ip))).mapEmpty()

    private fun postgresInet(value: String?): Inet? =
        value?.let { Inet().setAddress(InetAddress.getByName(it)) }

    private fun <T> offload(block: () -> T): Future<T> =
        vertx.executeBlocking(block, false)

    private fun hashPassword(password: String): String {
        val chars = password.toCharArray()
        return try {
            credentials.hashPassword(chars)
        } finally {
            chars.fill('\u0000')
        }
    }

    private fun verifyPassword(password: String, hash: String?): Boolean {
        val chars = password.toCharArray()
        return try {
            credentials.verifyPassword(chars, hash)
        } finally {
            chars.fill('\u0000')
        }
    }

    private fun validPassword(password: String): Boolean =
        password.length >= 8 && password.any(Char::isLetter) && password.any(Char::isDigit)

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun encrypt(value: String): String {
        val iv = randomBytes(12)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, encryptionKey(), GCMParameterSpec(128, iv))
        return Base64.getEncoder().encodeToString(iv + cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8)))
    }

    private fun decrypt(value: String): String {
        val bytes = Base64.getDecoder().decode(value)
        require(bytes.size > 28) { "MFA 密文格式无效" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), StandardCharsets.UTF_8)
    }

    private fun encryptionKey(): SecretKeySpec {
        val bytes = mfaEncryptionKey.toByteArray(StandardCharsets.UTF_8)
        require(bytes.size >= 32) {
            "启用 MFA 前请在 application.yaml 的 security.mfa-encryption-key 中配置至少 32 字节随机密钥；可用 openssl rand -hex 32 生成"
        }
        return SecretKeySpec(MessageDigest.getInstance("SHA-256").digest(bytes), "AES")
    }


    private fun base32(bytes: ByteArray): String {
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val result = StringBuilder()
        var buffer = 0
        var bits = 0
        bytes.forEach { byte ->
            buffer = (buffer shl 8) or (byte.toInt() and 0xff)
            bits += 8
            while (bits >= 5) {
                result.append(alphabet[(buffer shr (bits - 5)) and 31])
                bits -= 5
            }
        }
        if (bits > 0) result.append(alphabet[(buffer shl (5 - bits)) and 31])
        return result.toString()
    }


    private fun randomBytes(size: Int): ByteArray = ByteArray(size).also(SECURE_RANDOM::nextBytes)

    private companion object {
        val SECURE_RANDOM = SecureRandom()
    }
}
