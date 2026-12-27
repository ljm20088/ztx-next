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

private const val DATASET = "ztx-demo-tenants"
private const val VERSION = "v1"
private val TENANTS = listOf(
    DemoTenant("demo-east", "ZTX 演示企业（华东）"),
    DemoTenant("demo-west", "ZTX 演示企业（华南）"),
)

private data class DemoTenant(val code: String, val name: String)

fun main(args: Array<String>) {
    require(args.singleOrNull() == "seed") { "用法：./gradlew demoTenantSeed" }
    val config = AppConfig.load()
    DemoDatasetSafety.requireDevelopmentProfile(config.profile)
    require(config.databaseHost in setOf("localhost", "127.0.0.1", "::1")) {
        "租户演示数据仅允许连接本机数据库，拒绝远程数据库：${config.databaseHost}"
    }
    require(config.platformDatabaseName == "ztx_platform") {
        "租户演示数据仅允许用于 ztx_platform 控制面数据库"
    }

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
    val platformOptions = PgConnectOptions()
        .setHost(config.databaseHost)
        .setPort(config.databasePort)
        .setDatabase(config.platformDatabaseName)
        .setUser(config.databaseUser)
        .setPassword(config.databasePassword)
    val platformPool = PgBuilder.pool()
        .with(PoolOptions().setMaxSize(4))
        .connectingTo(platformOptions)
        .using(vertx)
        .build()

    try {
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
        TENANTS.forEach { spec ->
            val tenant = ensureDemoTenant(platformPool, lifecycle, actor, spec)
            val tenantPool = tenantPool(vertx, config, tenant.databaseName)
            try {
                val runtime = DocumentRuntime(
                    metadata,
                    PgDocumentStore(tenantPool, metadata),
                    ExternalReferenceRegistry.of(
                        listOf(
                            PgExternalReferenceProvider(
                                tenantPool,
                                mapOf("Currency" to "md.currency", "Unit" to "md.unit"),
                                displayFields = mapOf("Currency" to "currency_code", "Unit" to "unit_code"),
                            ),
                        ),
                    ),
                    DocumentBehaviorRegistry.discover(metadata),
                )
                val admin = tenantPool.preparedQuery(
                    """
                    SELECT id
                    FROM iam.tenant_user
                    WHERE role = 'TENANT_ADMIN' AND status = 'ACTIVE' AND disabled_at IS NULL
                    ORDER BY created_at
                    LIMIT 1
                    """.trimIndent(),
                ).execute().toCompletionStage().toCompletableFuture().join().firstOrNull()
                    ?: error("演示租户缺少有效的 TENANT_ADMIN：${tenant.code}")
                val context = RequestContext(tenant.id, admin.getUUID("id"), UUID.randomUUID().toString())
                seed(tenantPool, runtime, context)
                println("租户演示数据已准备：${tenant.code} / ${tenant.databaseName}")
            } finally {
                tenantPool.close().toCompletionStage().toCompletableFuture().join()
            }
        }
        println("租户演示数据集已准备：$DATASET/$VERSION；租户数量：${TENANTS.size}")
    } finally {
        platformPool.close().toCompletionStage().toCompletableFuture().join()
        vertx.close().toCompletionStage().toCompletableFuture().join()
    }
}

private fun ensureDemoTenant(
    platformPool: Pool,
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
    ).execute(Tuple.of(DATASET, VERSION, spec.code)).toCompletionStage().toCompletableFuture().join()
    if (registered.size() > 0) {
        val row = registered.first()
        val tenantId = row.getUUID("tenant_id")
        val databaseName = row.getString("database_name")
        val status = platformPool.preparedQuery(
            "SELECT status, code, database_name FROM platform.tenant WHERE id = $1",
        ).execute(Tuple.of(tenantId)).toCompletionStage().toCompletableFuture().join()
            .firstOrNull() ?: error("演示租户登记记录指向不存在的租户：${spec.code}")
        require(
            status.getString("code") == spec.code &&
                status.getString("status") == "ACTIVE" &&
                status.getString("database_name") == databaseName
        ) {
            "演示租户状态异常：${spec.code}（${status.getString("status")}）"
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

    val password = demoPassword()
    lifecycle.initializeTenantAdmin(spec.code, result.setupToken!!, "admin", password)
        .toCompletionStage().toCompletableFuture().join()

    platformPool.preparedQuery(
        """
        INSERT INTO platform.demo_tenant_dataset
            (dataset_key, dataset_version, seed_key, tenant_id, database_name, admin_username)
        VALUES ($1, $2, $3, $4, $5, 'admin')
        """.trimIndent(),
    ).execute(Tuple.of(DATASET, VERSION, spec.code, tenant.id, tenant.databaseName))
        .toCompletionStage().toCompletableFuture().join()

    println("新建演示租户管理员：${spec.code} / admin / $password（仅本次显示，请妥善保存）")
    return DemoTenantRecord(tenant.id, tenant.code, tenant.databaseName)
}

private data class DemoTenantRecord(val id: UUID, val code: String, val databaseName: String)

private fun tenantPool(vertx: Vertx, config: AppConfig, databaseName: String): Pool {
    require(databaseName.matches(Regex("ztx_t_[a-z0-9_]{1,48}"))) { "租户数据库名称不合法" }
    val options = PgConnectOptions()
        .setHost(config.databaseHost)
        .setPort(config.databasePort)
        .setDatabase(databaseName)
        .setUser(config.databaseUser)
        .setPassword(config.databasePassword)
    return PgBuilder.pool()
        .with(PoolOptions().setMaxSize(3))
        .connectingTo(options)
        .using(vertx)
        .build()
}

private fun demoPassword(): String {
    val bytes = ByteArray(24)
    SecureRandom().nextBytes(bytes)
    return "Ztx-" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes) + "9"
}
