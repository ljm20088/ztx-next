package com.ztx.erp.demo

import com.ztx.erp.AppConfig
import com.ztx.erp.auth.PlatformAdmin
import com.ztx.erp.auth.PlatformTenant
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import com.ztx.erp.runtime.PgDocumentStore
import com.ztx.erp.runtime.PgExternalReferenceProvider
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Vertx
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import io.vertx.sqlclient.Tuple
import org.flywaydb.core.Flyway
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID

private const val DEMO_TENANT_DATASET = "ztx-demo-tenants"
private const val DEMO_TENANT_VERSION = "v1"
private val DEMO_TENANTS = listOf(
    DemoTenant("demo-east", "ZTX 演示企业（华东）"),
    DemoTenant("demo-west", "ZTX 演示企业（华南）"),
)

private data class DemoTenant(val code: String, val name: String)
private data class DemoTenantRecord(val id: UUID, val code: String, val databaseName: String)

/**
 * demoDataSeed / demoDataReset 的租户级编排。
 * 重置只清除登记的业务演示数据，保留租户、数据库和演示租户登记。
 */
internal fun runDemoTenantDataset(action: String, config: AppConfig) {
    require(action in setOf("seed", "reset")) { "操作必须是 seed 或 reset" }
    DemoDatasetSafety.requireDevelopmentProfile(config.profile)
    DemoDatasetSafety.requireLocalDatabaseHost(config.databaseHost)
    DemoDatasetSafety.requirePlatformDatabaseName(config.platformDatabaseName)

    Flyway.configure()
        .dataSource(
            "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.platformDatabaseName}",
            config.databaseUser,
            config.databasePassword,
        )
        .locations("classpath:db/platform-migration")
        .schemas("platform", "iam", "audit")
        .defaultSchema("platform")
        .load()
        .migrate()

    val vertx = Vertx.vertx()
    val platformPool = createDemoPool(vertx, config, config.platformDatabaseName, 4)
    try {
        if (action == "seed") {
            seedDemoTenants(platformPool, vertx, config)
        } else {
            resetDemoTenants(platformPool, vertx, config)
        }
    } finally {
        platformPool.close().toCompletionStage().toCompletableFuture().join()
        vertx.close().toCompletionStage().toCompletableFuture().join()
    }
}

private fun seedDemoTenants(platformPool: Pool, vertx: Vertx, config: AppConfig) {
    val actor = platformPool.preparedQuery(
        """
        SELECT id, username, mfa_enabled
        FROM iam.platform_admin
        WHERE disabled_at IS NULL
        ORDER BY created_at
        LIMIT 1
        """.trimIndent(),
    ).execute().toCompletionStage().toCompletableFuture().join()
        .firstOrNull()
        ?.let { PlatformAdmin(it.getUUID("id"), it.getString("username"), it.getBoolean("mfa_enabled")) }
        ?: error("请先通过平台管理页面初始化平台管理员，再执行租户演示数据初始化")

    val metadata = MetadataRegistry.loadAll()
    val tenantDatabaseProvisioner = TenantDatabaseProvisioner(
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres",
        config.databaseUser,
        config.databasePassword,
        metadata,
    )
    val lifecycle = PlatformTenant(
        vertx,
        platformPool,
        tenantDatabaseProvisioner,
        config.databaseUser,
        config.databasePassword,
    )

    DEMO_TENANTS.forEach { spec ->
        val tenant = ensureDemoTenant(platformPool, vertx, config, lifecycle, actor, spec)
        val tenantPool = createDemoPool(vertx, config, tenant.databaseName, 3)
        try {
            val runtime = DocumentRuntime(
                metadata,
                PgDocumentStore(tenantPool, metadata),
                ExternalReferenceRegistry.of(listOf(
                    PgExternalReferenceProvider(
                        tenantPool,
                        mapOf("Currency" to "md.currency", "Unit" to "md.unit"),
                        displayFields = mapOf("Currency" to "currency_code", "Unit" to "unit_code"),
                    ),
                )),
                DocumentBehaviorRegistry.discover(metadata),
            )
            val context = demoTenantContext(tenantPool, tenant.id, tenant.code)
            seed(tenantPool, runtime, context)
            println("租户演示数据已准备：${tenant.code} / ${tenant.databaseName}")
        } finally {
            tenantPool.close().toCompletionStage().toCompletableFuture().join()
        }
    }
    println("租户演示数据集已准备：$DEMO_TENANT_DATASET/$DEMO_TENANT_VERSION；租户数量：${DEMO_TENANTS.size}")
}

private fun ensureDemoTenant(
    platformPool: Pool,
    vertx: Vertx,
    config: AppConfig,
    lifecycle: PlatformTenant,
    actor: PlatformAdmin,
    spec: DemoTenant,
): DemoTenantRecord {
    // 先占用固定 seed key。即使进程在正式租户开通中途退出，下一次仍能识别并恢复。
    platformPool.preparedQuery(
        """
        INSERT INTO platform.demo_tenant_dataset
            (dataset_key, dataset_version, seed_key, admin_username, status)
        VALUES ($1, $2, $3, 'admin', 'CREATING')
        ON CONFLICT (dataset_key, dataset_version, seed_key) DO NOTHING
        """.trimIndent(),
    ).execute(Tuple.of(DEMO_TENANT_DATASET, DEMO_TENANT_VERSION, spec.code))
        .toCompletionStage().toCompletableFuture().join()

    val registration = platformPool.preparedQuery(
        """
        SELECT tenant_id, database_name, created_at
        FROM platform.demo_tenant_dataset
        WHERE dataset_key = $1 AND dataset_version = $2 AND seed_key = $3
        """.trimIndent(),
    ).execute(Tuple.of(DEMO_TENANT_DATASET, DEMO_TENANT_VERSION, spec.code))
        .toCompletionStage().toCompletableFuture().join().first()

    val tenant: DemoTenantRecord
    var setupToken: String? = null
    if (registration.getUUID("tenant_id") != null) {
        val tenantId = registration.getUUID("tenant_id")
        val databaseName = registration.getString("database_name")
        val tenantRow = platformPool.preparedQuery(
            "SELECT tenant_code AS code, status, database_name FROM platform.tenant WHERE id = $1",
        ).execute(Tuple.of(tenantId)).toCompletionStage().toCompletableFuture().join()
            .firstOrNull() ?: error("演示租户登记记录指向不存在的租户：${spec.code}")
        require(
            tenantRow.getString("code") == spec.code &&
                tenantRow.getString("status") == "ACTIVE" &&
                tenantRow.getString("database_name") == databaseName,
        ) { "演示租户状态或数据库登记不匹配：${spec.code}" }
        tenant = DemoTenantRecord(tenantId, spec.code, databaseName)
    } else {
        val existing = platformPool.preparedQuery(
            """
            SELECT t.id, t.tenant_name AS name, t.status, t.created_at >= d.created_at AS created_after_reservation
            FROM platform.tenant t
            CROSS JOIN platform.demo_tenant_dataset d
            WHERE t.tenant_code = $1
              AND d.dataset_key = $2 AND d.dataset_version = $3 AND d.seed_key = $1
            """.trimIndent(),
        ).execute(Tuple.of(spec.code, DEMO_TENANT_DATASET, DEMO_TENANT_VERSION))
            .toCompletionStage().toCompletableFuture().join().firstOrNull()
        if (existing != null) {
            require(
                existing.getString("name") == spec.name &&
                    existing.getBoolean("created_after_reservation"),
            ) {
                "租户编码 ${spec.code} 已存在但无法证明由本次演示初始化创建；为避免接管真实租户，已拒绝继续"
            }
        }

        val result = lifecycle.create(spec.code, spec.name, actor.id)
            .toCompletionStage().toCompletableFuture().join()
        val created = result.tenant
        require(created.status == "ACTIVE") {
            "演示租户开通尚未完成：${spec.code}（${created.status}）；可稍后重新执行 demoDataSeed 恢复"
        }
        setupToken = result.setupToken
        platformPool.preparedQuery(
            """
            UPDATE platform.demo_tenant_dataset
            SET tenant_id = $1, database_name = $2, status = 'READY'
            WHERE dataset_key = $3 AND dataset_version = $4 AND seed_key = $5
              AND (tenant_id IS NULL OR tenant_id = $1)
            """.trimIndent(),
        ).execute(Tuple.of(created.id, created.databaseName, DEMO_TENANT_DATASET, DEMO_TENANT_VERSION, spec.code))
            .toCompletionStage().toCompletableFuture().join()
        tenant = DemoTenantRecord(created.id, created.code, created.databaseName)
    }

    val pool = createDemoPool(vertx, config, tenant.databaseName, 2)
    try {
        val hasAdmin = pool.preparedQuery(
            "SELECT EXISTS (SELECT 1 FROM iam.tenant_user WHERE role = 'TENANT_ADMIN')",
        ).execute().toCompletionStage().toCompletableFuture().join().first().getBoolean(0)
        if (!hasAdmin) {
            val token = setupToken ?: lifecycle.issueTenantAdminSetupToken(spec.code)
                .toCompletionStage().toCompletableFuture().join()
            val password = demoPassword()
            lifecycle.initializeTenantAdmin(spec.code, token, "admin", password)
                .toCompletionStage().toCompletableFuture().join()
            println("演示租户管理员凭据：${spec.code} / admin / $password（仅本次显示，请妥善保存）")
        }
    } finally {
        pool.close().toCompletionStage().toCompletableFuture().join()
    }
    return tenant
}

private fun resetDemoTenants(platformPool: Pool, vertx: Vertx, config: AppConfig) {
    val rows = platformPool.preparedQuery(
        """
        SELECT d.tenant_id, d.database_name, t.tenant_code AS code, t.status, t.database_name AS registered_database
        FROM platform.demo_tenant_dataset d
        JOIN platform.tenant t ON t.id = d.tenant_id
        WHERE d.dataset_key = $1 AND d.dataset_version = $2
        ORDER BY d.seed_key
        """.trimIndent(),
    ).execute(Tuple.of(DEMO_TENANT_DATASET, DEMO_TENANT_VERSION))
        .toCompletionStage().toCompletableFuture().join()

    rows.forEach { row ->
        val tenantId = row.getUUID("tenant_id")
        val code = row.getString("code")
        val databaseName = row.getString("database_name")
        require(DEMO_TENANTS.any { it.code == code }) { "拒绝重置未列入演示租户清单的租户：$code" }
        require(row.getString("registered_database") == databaseName) { "演示租户数据库登记不匹配：$code" }
        DemoDatasetSafety.requireTenantDatabaseName(databaseName)

        val pool = createDemoPool(vertx, config, databaseName, 2)
        try {
            val identity = pool.preparedQuery(
                "SELECT id FROM platform.tenant_info WHERE id = $1 AND code = $2",
            ).execute(Tuple.of(tenantId, code)).toCompletionStage().toCompletableFuture().join()
            require(identity.size() == 1) { "租户数据库身份不匹配，拒绝重置：$code" }
            reset(pool, RequestContext(tenantId, UUID.randomUUID(), UUID.randomUUID().toString()))
            println("已重置演示租户业务数据：$code（租户和数据库保留）")
        } finally {
            pool.close().toCompletionStage().toCompletableFuture().join()
        }
    }
    println("演示租户重置完成：仅处理已登记租户；保留租户注册、数据库和登记记录。")
}

private fun demoTenantContext(pool: Pool, tenantId: UUID, code: String): RequestContext {
    val identity = pool.preparedQuery(
        "SELECT id FROM platform.tenant_info WHERE id = $1 AND code = $2",
    ).execute(Tuple.of(tenantId, code)).toCompletionStage().toCompletableFuture().join()
    require(identity.size() == 1) { "租户数据库身份信息不匹配：$code" }
    val admin = pool.preparedQuery(
        """
        SELECT id
        FROM iam.tenant_user
        WHERE role = 'TENANT_ADMIN' AND status = 'ACTIVE' AND disabled_at IS NULL
        ORDER BY created_at
        LIMIT 1
        """.trimIndent(),
    ).execute().toCompletionStage().toCompletableFuture().join().firstOrNull()
        ?: error("演示租户缺少有效的 TENANT_ADMIN：$code")
    return RequestContext(tenantId, admin.getUUID("id"), UUID.randomUUID().toString())
}

private fun createDemoPool(vertx: Vertx, config: AppConfig, databaseName: String, maxSize: Int): Pool {
    require(databaseName == config.platformDatabaseName || databaseName.matches(Regex("(?:ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})"))) {
        "拒绝连接非平台或非租户数据库：$databaseName"
    }
    val options = PgConnectOptions()
        .setHost(config.databaseHost)
        .setPort(config.databasePort)
        .setDatabase(databaseName)
        .setUser(config.databaseUser)
        .setPassword(config.databasePassword)
    return PgBuilder.pool()
        .with(PoolOptions().setMaxSize(maxSize))
        .connectingTo(options)
        .using(vertx)
        .build()
}

private fun demoPassword(): String {
    val bytes = ByteArray(24)
    SecureRandom().nextBytes(bytes)
    return "Ztx-" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes) + "9"
}
