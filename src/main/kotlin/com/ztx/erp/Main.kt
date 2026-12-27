package com.ztx.erp

import com.ztx.erp.auth.PlatformAuthRoutes
import com.ztx.erp.auth.PlatformAuthService
import com.ztx.erp.auth.TenantAuthRoutes
import com.ztx.erp.auth.TenantAuthService
import com.ztx.erp.auth.TenantLifecycleRoutes
import com.ztx.erp.auth.TenantLifecycleService
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataFileWatcher
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.MetadataRuntimeSnapshot
import com.ztx.erp.runtime.MetadataRuntimeSnapshots
import com.ztx.erp.runtime.PgDocumentStore
import com.ztx.erp.runtime.PgExternalReferenceProvider
import com.ztx.erp.runtime.SchemaSynchronizer
import com.ztx.erp.runtime.loadFromDirectory
import com.ztx.erp.runtime.registerBusinessRoutes
import com.ztx.erp.runtime.registerDocumentRoutes
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import org.flywaydb.core.Flyway
import java.nio.file.Paths

fun main(args: Array<String>) {
    val config = AppConfig.load()

    // gradlew run 是标准开发入口；开发环境启动时自动补建缺失的平台控制面数据库。
    ensurePlatformDatabaseExists(config)

    // 平台控制面使用独立数据库，租户注册表、平台管理员和平台审计不进入业务数据库。
    val platformMigration = Flyway.configure()
        .dataSource(
            "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.platformDatabaseName}",
            config.databaseUser,
            config.databasePassword,
        )
        .locations("classpath:db/platform-migration")
        .schemas("platform", "iam", "audit")
        .defaultSchema("platform")
        .load()
    if (config.schemaSyncMode == "plan") {
        platformMigration.info().pending().forEach { pending ->
            println("[平台控制面 Flyway 待执行] ${pending.version ?: "repeatable"} ${pending.description}")
        }
    } else {
        when (config.flywayMode) {
            "migrate" -> platformMigration.migrate()
            "validate" -> {
                platformMigration.validate()
                val pending = platformMigration.info().pending()
                require(pending.isEmpty()) {
                    "平台控制面数据库存在 ${pending.size} 个待执行迁移；请先执行受控部署准备"
                }
            }
        }
    }

    val flyway = Flyway.configure()
    flyway.dataSource(
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.databaseName}",
        config.databaseUser,
        config.databasePassword,
    )
    flyway.locations("classpath:db/migration")
    flyway.schemas("platform", "pur", "md", "mfg")
    flyway.defaultSchema("platform")
    val migration = flyway.load()
    if (config.schemaSyncMode == "plan") {
        // plan 必须保持只读；Flyway info 可在全新数据库上展示待执行迁移，不创建 Schema History。
        migration.info().pending().forEach { pending ->
            println("[Flyway 待执行] ${pending.version ?: "repeatable"} ${pending.description}")
        }
    } else {
        when (config.flywayMode) {
            "migrate" -> migration.migrate()
            "validate" -> {
                migration.validate()
                val pending = migration.info().pending()
                require(pending.isEmpty()) {
                    "检测到 ${pending.size} 个待执行 Flyway 迁移；生产服务启动前请先执行受控部署准备"
                }
            }
        }
    }

    val metadataDirectory = Paths.get(config.metadataDirectory)
    val metadataRegistry =
        if (config.metadataHotReloadEnabled) {
            MetadataRegistry.loadFromDirectory(metadataDirectory)
        } else {
            MetadataRegistry.loadAll()
        }
    val schemaSynchronizer = SchemaSynchronizer(
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.databaseName}",
        config.databaseUser,
        config.databasePassword,
    )
    when (config.schemaSyncMode) {
        "apply" -> schemaSynchronizer.synchronize(metadataRegistry)
        "validate" -> schemaSynchronizer.validate(metadataRegistry)
        "plan" -> schemaSynchronizer.diff(metadataRegistry).forEach { statement ->
            println("[${statement.description}]")
            if (statement.sql.isNotBlank()) println(statement.sql)
        }
    }

    require(config.schemaSyncMode != "plan" || args.contains("--prepare")) {
        "plan 模式只允许通过 --prepare 执行，不会启动应用服务"
    }

    // 部署任务只执行平台控制面、业务数据库的 Flyway 与 DocType Schema 准备，不启动 HTTP Server。
    if (args.contains("--prepare")) return

    val vertx = Vertx.vertx()
    val connectOptions = PgConnectOptions()
    connectOptions.setHost(config.databaseHost)
    connectOptions.setPort(config.databasePort)
    connectOptions.setDatabase(config.databaseName)
    connectOptions.setUser(config.databaseUser)
    connectOptions.setPassword(config.databasePassword)

    val poolBuilder = PgBuilder.pool()
    poolBuilder.with(PoolOptions().setMaxSize(5))
    val configuredPool = poolBuilder.connectingTo(connectOptions)
    val database = configuredPool.using(vertx).build()

    // 平台管理员、租户注册表与平台审计只连接控制面数据库。
    val platformConnectOptions = PgConnectOptions()
    platformConnectOptions.setHost(config.databaseHost)
    platformConnectOptions.setPort(config.databasePort)
    platformConnectOptions.setDatabase(config.platformDatabaseName)
    platformConnectOptions.setUser(config.databaseUser)
    platformConnectOptions.setPassword(config.databasePassword)

    val platformPoolBuilder = PgBuilder.pool()
    platformPoolBuilder.with(PoolOptions().setMaxSize(3))
    val platformDatabase = platformPoolBuilder.connectingTo(platformConnectOptions).using(vertx).build()

    val snapshots = MetadataRuntimeSnapshots(createRuntimeSnapshot(metadataRegistry, database))
    val tenantLifecycleService = TenantLifecycleService(
        vertx,
        platformDatabase,
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.databaseName}",
        config.databaseUser,
        config.databasePassword,
        metadataRegistry,
    )
    val tenantAuthService = TenantAuthService(
        vertx,
        platformDatabase,
        config.databaseHost,
        config.databasePort,
        config.databaseUser,
        config.databasePassword,
    ) { tenantPool ->
        val current = snapshots.current()
        checkNotNull(createRuntimeSnapshot(current.metadata, tenantPool, current.behaviors).documentRuntime)
    }
    Runtime.getRuntime().addShutdownHook(
        Thread { tenantAuthService.close().toCompletionStage().toCompletableFuture().join() },
    )
    val router = createRouter(
        vertx,
        database,
        config.serviceName,
        metadataRegistry,
        snapshots,
        platformDatabase,
        config.mfaEncryptionKey,
        config.secureCookies,
        tenantLifecycleService,
        tenantAuthService,
    )
    val metadataWatcher =
        if (config.metadataHotReloadEnabled) {
            MetadataFileWatcher(metadataDirectory, snapshots) { updatedMetadata, previous ->
                // 业务 Kotlin 行为与路由属于代码部署；仅重建使用新 Metadata 的 Runtime / Store。
                createRuntimeSnapshot(updatedMetadata, database, previous.behaviors)
            }.start()
        } else {
            null
        }
    if (metadataWatcher != null) {
        Runtime.getRuntime().addShutdownHook(Thread { metadataWatcher.close() })
        println("[Metadata 热更新] 已启用，监控目录：${metadataDirectory.toAbsolutePath().normalize()}")
    }

    val server = vertx.createHttpServer()
    server.requestHandler(router)
    val listenFuture = server.listen(config.httpPort)
    listenFuture.onSuccess { println("${config.applicationName} Server listening on ${it.actualPort()}") }
    listenFuture.onFailure {
        metadataWatcher?.close()
        System.err.println("Unable to start ${config.applicationName} Server: ${it.message}")
        vertx.close()
    }
}

/**
 * 每个 Runtime Snapshot 持有相互匹配的 Metadata、DocumentRuntime、Store 和业务行为注册表。
 * Metadata 热更新时复用代码行为实例，只替换由新 Metadata 构建的 Runtime / Store。
 */
internal fun createRuntimeSnapshot(
    metadataRegistry: MetadataRegistry,
    database: Pool?,
    behaviors: DocumentBehaviorRegistry? = null,
): MetadataRuntimeSnapshot {
    val behaviorRegistry = behaviors ?: DocumentBehaviorRegistry.discover(metadataRegistry)
    val externalReferences =
        if (database == null) {
            ExternalReferenceRegistry.empty()
        } else {
            ExternalReferenceRegistry.of(
                listOf(
                    PgExternalReferenceProvider(
                        database,
                        mapOf("Currency" to "md.currency", "Unit" to "md.unit"),
                        displayFields = mapOf("Currency" to "currency_code", "Unit" to "unit_code"),
                        searchFields = mapOf(
                            "Currency" to listOf("currency_code", "currency_name"),
                            "Unit" to listOf("unit_code", "unit_name"),
                        ),
                    ),
                ),
            )
        }
    val documentRuntime =
        database?.let {
            DocumentRuntime(
                metadataRegistry,
                PgDocumentStore(it, metadataRegistry),
                externalReferences = externalReferences,
                behaviors = behaviorRegistry,
            )
        }
    return MetadataRuntimeSnapshot(
        metadata = metadataRegistry,
        documentRuntime = documentRuntime,
        behaviors = behaviorRegistry,
    )
}

internal fun createRouter(
    vertx: Vertx,
    database: Pool? = null,
    serviceName: String = "ztx-erp",
    metadataRegistry: MetadataRegistry = MetadataRegistry.loadAll(),
    snapshotManager: MetadataRuntimeSnapshots? = null,
    platformDatabase: Pool? = null,
    mfaEncryptionKey: String = "",
    secureCookies: Boolean = false,
    tenantLifecycleService: TenantLifecycleService? = null,
    tenantAuthService: TenantAuthService? = null,
): Router {
    val router = Router.router(vertx)
    val snapshots = snapshotManager ?: MetadataRuntimeSnapshots(createRuntimeSnapshot(metadataRegistry, database))
    val behaviorRegistry = snapshots.current().behaviors

    router.get("/health/live").handler { ctx ->
        ctx.json(JsonObject().put("status", "UP").put("service", serviceName))
    }
    router.get("/health/ready").handler { ctx ->
        if (database == null) {
            ctx.response().setStatusCode(503).end(
                JsonObject().put("status", "NOT_READY").put("database", "NOT_CONFIGURED").encode(),
            )
        } else {
            val connectionFuture = database.getConnection()
            connectionFuture.onSuccess { connection ->
                connection.close()
                if (platformDatabase == null) {
                    ctx.json(JsonObject().put("status", "READY").put("database", "UP"))
                } else {
                    platformDatabase.getConnection().onSuccess { platformConnection ->
                        platformConnection.close()
                        ctx.json(
                            JsonObject()
                                .put("status", "READY")
                                .put("database", "UP")
                                .put("platformDatabase", "UP"),
                        )
                    }.onFailure { failure ->
                        ctx.response().setStatusCode(503).end(
                            JsonObject()
                                .put("status", "NOT_READY")
                                .put("database", "UP")
                                .put("platformDatabase", "DOWN")
                                .put("message", failure.message ?: "平台控制面数据库连接失败")
                                .encode(),
                        )
                    }
                }
            }
            connectionFuture.onFailure { failure ->
                ctx.response().setStatusCode(503).end(
                    JsonObject()
                        .put("status", "NOT_READY")
                        .put("database", "DOWN")
                        .put("message", failure.message ?: "数据库连接失败")
                        .encode(),
                )
            }
        }
    }
    tenantAuthService?.let { tenantAuthentication ->
        val initializeTenantAdmin: (String, String, String, String) -> io.vertx.core.Future<Void> =
            { tenantCode, token, username, password ->
                tenantLifecycleService?.initializeTenantAdmin(tenantCode, token, username, password)
                    ?: io.vertx.core.Future.failedFuture("租户初始化服务不可用")
            }
        TenantAuthRoutes(tenantAuthentication, initializeTenantAdmin, secureCookies).register(router)
        val protectedPaths = buildList {
            add("/api/v1/documents")
            add("/api/v1/documents/*")
            add("/api/v1/number-rules")
            add("/api/v1/number-rules/*")
            add("/api/v1/references/*")
            addAll(behaviorRegistry.routes.map { it.path })
        }
        tenantAuthentication.protect(router, protectedPaths)
    }
    router.get("/api/v1/metadata/:doctype").handler { ctx ->
        val snapshot = snapshots.current()
        val doctype = ctx.pathParam("doctype") ?: ""
        val definition = runCatching { snapshot.metadata.get(doctype) }.getOrNull()
        if (definition == null) {
            ctx.response().setStatusCode(404).end()
            return@handler
        }
        ctx.response().putHeader("x-ztx-metadata-revision", snapshot.revision.toString())
        ctx.json(
            JsonObject()
                .put("valid", true)
                .put("metadata", snapshot.metadata.raw(doctype))
                .put("version", definition.version)
                .put("runtimeRevision", snapshot.revision),
        )
    }
    registerDocumentRoutes(router) { snapshots.current().documentRuntime }
    // 业务路由来自 Kotlin 代码，热更新仅允许保持 DocType 集合 / module 不变的 Metadata 调整。
    registerBusinessRoutes(router, behaviorRegistry)
    platformDatabase?.let { controlPlane ->
        val platformAuthService = PlatformAuthService(controlPlane, mfaEncryptionKey)
        PlatformAuthRoutes(platformAuthService, secureCookies).register(router)
        tenantLifecycleService?.let { lifecycleService ->
            TenantLifecycleRoutes(platformAuthService, lifecycleService).register(router)
        }
    }
    return router
}
