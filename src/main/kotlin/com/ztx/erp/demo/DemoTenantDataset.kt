package com.ztx.erp.demo

import com.ztx.erp.AppConfig
import com.ztx.erp.auth.PlatformAdmin
import com.ztx.erp.auth.TenantLifecycleService
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataRegistry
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
    val lifecycle = TenantLifecycleService(
        vertx,
        platformPool,
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres",
        config.databaseUser,
        config.databasePassword,
        metadata,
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
    lifecycle: TenantLifecycleService,
    actor: PlatformAdmin,
    spec: DemoTenant,
): DemoTenantRecord {
    val registered = platformPool.preparedQuery(
        """
        SELECT tenant_id, database_name
        FROM platform.demo_tenant_dataset
        WHERE dataset_key = $1 AND dataset_version = $2 AND seed_key = $3
        """.trimIndent(),
    ).execute(Tuple.of(DEMO_TENANT_DATASET, DEMO_TENANT_VERSION, spec.code))
        .toCompletionStage().toCompletableFuture().join()

    if (registered.size() > 0) {
        val row = registered.first()
        val tenantId = row.getUUID("tenant_id")
        val databaseName = row.getString("database_name")
        val tenantRow = platformPool.preparedQuery(
            "SELECT code, status, database_name FROM platform.tenant WHERE id = $1",
        ).execute(Tuple.of(tenantId)).toCompletionStage().toCompletableFuture().join()
            .firstOrNull() ?: error("演示租户登记记录指向不存在的租户：${spec.code}")
        require(
            tenantRow.getString("code") == spec.code &&
                tenantRow.getString("status") == "ACTIVE" &&
                tenantRow.getString("database_name") == databaseName,
        ) { "演示租户状态或数据库登记不匹配：${spec.code}" }

        val pool = createDemoPool(vertx, config, databaseName, 2)
        try {
            val hasAdmin = pool.preparedQuery(
                "SELECT EXISTS (SELECT 1 FROM iam.tenant_user WHERE role = 'TENANT_ADMIN')",
            ).execute().toCompletionStage().toCompletableFuture().join().first().getBoolean(0)
            if (!hasAdmin) {
                val token = lifecycle.issueTenantAdminSetupToken(spec.code)
                    .toCompletionStage().toCompletableFuture().join()
                val password = demoPassword()
                lifecycle.initializeTenantAdmin(spec.code, token, "admin", password)
                    .toCompletionStage().toCompletableFuture().join()
                println("恢复演示租户管理员：${spec.code} / admin / $password（仅本次显示，请妥善保存）")
            }
        } finally {
            pool.close().toCompletionStage().toCompletableFuture().join()
        }
        return DemoTenantRecord(tenantId, spec.code, databaseName)
    }

    val existing = platformPool.preparedQuery(
        "SELECT id FROM platform.tenant WHERE code = $1",
    ).execute(Tuple.of(spec.code)).toCompletionStage().toCompletableFuture().join()
    require(existing.size() == 0) {
        "租户编码 ${spec.code} 已存在但不属于 ZTX Demo Seed；为避免触碰真实租户，已拒绝接管"
    }

    val result = lifecycle.create(spec.code, spec.name, actor)
        .toCompletionStage().toCompletableFuture().join()
    val tenant = result.tenant
    require(tenant.status == "ACTIVE" && !result.setupToken.isNullOrBlank()) {
        "演示租户开通未完成：${spec.code}（${tenant.status}）"
    }

    // 先登记已由正式生命周期创建的租户，再初始化管理员；初始化失败时可签发新 token 恢复。
    platformPool.preparedQuery(
        """
        INSERT INTO platform.demo_tenant_dataset
            (dataset_key, dataset_version, seed_key, tenant_id, database_name, admin_username)
        VALUES ($1, $2, $3, $4, $5, 'admin')
        """.trimIndent(),
    ).execute(Tuple.of(DEMO_TENANT_DATASET, DEMO_TENANT_VERSION, spec.code, tenant.id, tenant.databaseName))
        .toCompletionStage().toCompletableFuture().join()

    val password = demoPassword()
    lifecycle.initializeTenantAdmin(spec.code, result.setupToken!!, "admin", password)
        .toCompletionStage().toCompletableFuture().join()
    println("新建演示租户管理员：${spec.code} / admin / $password（仅本次显示，请妥善保存）")
    return DemoTenantRecord(tenant.id, tenant.code, tenant.databaseName)
}

private fun resetDemoTenants(platformPool: Pool, vertx: Vertx, config: AppConfig) {
    val rows = platformPool.preparedQuery(
        """
        SELECT d.tenant_id, d.database_name, t.code, t.status, t.database_name AS registered_database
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
    require(databaseName == config.platformDatabaseName || databaseName.matches(Regex("ztx_t_[a-z0-9_]{1,48}"))) {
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
