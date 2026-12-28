package com.ztx.erp

import com.ztx.erp.auth.assignTenantDefaultData
import com.ztx.erp.auth.PlatformAuthRoutes
import com.ztx.erp.auth.PlatformAuthService
import com.ztx.erp.auth.TenantAuthRoutes
import com.ztx.erp.auth.TenantAuthService
import com.ztx.erp.auth.PlatformTenant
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
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import com.ztx.erp.runtime.registerBusinessRoutes
import com.ztx.erp.runtime.registerDocumentRoutes
import com.ztx.erp.runtime.loadPlatformFromDirectory
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.loadFromDirectory
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.handler.BodyHandler
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import org.flywaydb.core.Flyway
import java.nio.file.Paths
import java.sql.DriverManager
import java.util.UUID

fun main(args: Array<String>) {
    val config = AppConfig.load()

    // 平台是唯一启动入口；开发环境只需自动补建控制面数据库。
    ensurePlatformDatabaseExists(config)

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
    if (config.flywayMode == "migrate") {
        platformMigration.migrate()
    } else {
        platformMigration.validate()
        val pending = platformMigration.info().pending()
        require(pending.isEmpty()) {
            "平台控制面数据库存在 ${pending.size} 个待执行迁移；请先执行受控部署准备"
        }
    }

    val metadataDirectory = Paths.get(config.metadataDirectory)
    val metadataRegistry =
        if (config.metadataHotReloadEnabled) {
            MetadataRegistry.loadFromDirectory(metadataDirectory)
        } else {
            MetadataRegistry.loadAll()
        }
    val platformMetadataRegistry =
        if (config.metadataHotReloadEnabled) {
            MetadataRegistry.loadPlatformFromDirectory(metadataDirectory)
        } else {
            MetadataRegistry.loadPlatformAll()
        }

    // --prepare 默认只准备平台控制面；指定租户数据库时才执行该租户的结构准备。
    if (args.contains("--prepare")) {
        System.getenv("ZTX_PREPARE_TENANT_DATABASE")?.let { databaseName ->
            prepareTenantDatabase(config, databaseName, metadataRegistry)
        }
        return
    }

    val vertx = Vertx.vertx()
    val platformConnectOptions = PgConnectOptions()
        .setHost(config.databaseHost)
        .setPort(config.databasePort)
        .setDatabase(config.platformDatabaseName)
        .setUser(config.databaseUser)
        .setPassword(config.databasePassword)

    val platformDatabase = PgBuilder.pool()
        .with(PoolOptions().setMaxSize(5))
        .connectingTo(platformConnectOptions)
        .using(vertx)
        .build()

    // 启动时不连接任何租户业务库；每个请求通过租户会话解析出独立 Runtime。
    val snapshots = MetadataRuntimeSnapshots(createRuntimeSnapshot(metadataRegistry, null))
    val maintenanceJdbcUrl =
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres"
    val tenantDatabaseProvisioner = TenantDatabaseProvisioner(
        maintenanceJdbcUrl,
        config.databaseUser,
        config.databasePassword,
        metadataRegistry,
    )
    val platformTenant = PlatformTenant(
        vertx,
        platformDatabase,
        tenantDatabaseProvisioner,
        config.databaseUser,
        config.databasePassword,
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
        null,
        config.serviceName,
        metadataRegistry,
        snapshots,
        platformDatabase,
        config.mfaEncryptionKey,
        config.secureCookies,
        platformTenant,
        tenantAuthService,
        platformMetadataRegistry,
    )
    val metadataWatcher =
        if (config.metadataHotReloadEnabled) {
            MetadataFileWatcher(metadataDirectory, snapshots) { updatedMetadata, previous ->
                createRuntimeSnapshot(updatedMetadata, null, previous.behaviors)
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
 * 受控部署准备只允许操作控制面注册表中 ACTIVE 的租户数据库。
 * 目标数据库名不是普通应用配置，也不能由业务 HTTP 请求指定。
 */
internal fun prepareTenantDatabase(config: AppConfig, databaseName: String, metadataRegistry: MetadataRegistry) {
    require(databaseName.matches(Regex("(?:ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})"))) {
        "租户数据库名称不合法"
    }
    val platformJdbcUrl =
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.platformDatabaseName}"
    val tenantId = DriverManager.getConnection(platformJdbcUrl, config.databaseUser, config.databasePassword).use { connection ->
        connection.prepareStatement(
            "SELECT id FROM platform.tenant WHERE database_name = ? AND status = 'ACTIVE'",
        ).use { statement ->
            statement.setString(1, databaseName)
            statement.executeQuery().use { rows ->
                if (rows.next()) rows.getObject("id", UUID::class.java) else null
            }
        }
    }
    requireNotNull(tenantId) { "目标数据库未登记为 ACTIVE 租户：$databaseName" }

    val jdbcUrl = "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/$databaseName"
    val migration = Flyway.configure()
        .dataSource(jdbcUrl, config.databaseUser, config.databasePassword)
        .locations("classpath:db/migration")
        .schemas("platform", "pur", "md", "mfg")
        .defaultSchema("platform")
        .load()
    if (config.flywayMode == "migrate") {
        migration.migrate()
    } else {
        migration.validate()
        val pending = migration.info().pending()
        require(pending.isEmpty()) {
            "租户数据库存在 ${pending.size} 个待执行 Flyway 迁移：$databaseName"
        }
    }

    val synchronizer = SchemaSynchronizer(jdbcUrl, config.databaseUser, config.databasePassword)
    when (config.schemaSyncMode) {
        "apply" -> {
            synchronizer.synchronize(metadataRegistry)
            val seededRules = DriverManager.getConnection(jdbcUrl, config.databaseUser, config.databasePassword).use { connection ->
                connection.autoCommit = false
                try {
                    val count = assignTenantDefaultData(connection, tenantId)
                    connection.commit()
                    count
                } catch (failure: Throwable) {
                    connection.rollback()
                    throw failure
                }
            }
            if (seededRules > 0) println("[租户默认数据初始化] 已为租户绑定 $seededRules 条迁移默认记录")
        }
        "validate" -> synchronizer.validate(metadataRegistry)
        "plan" -> synchronizer.diff(metadataRegistry).forEach { statement ->
            println("[${statement.description}]")
            if (statement.sql.isNotBlank()) println(statement.sql)
        }
    }
}

/**
 * 每个 Runtime Snapshot 持有相互匹配的 Metadata、DocumentRuntime、Store 和业务行为注册表。
 * 租户请求的 DocumentRuntime 由 TenantAuthService 根据已验证的租户数据库连接动态创建。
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
    platformTenant: PlatformTenant? = null,
    tenantAuthService: TenantAuthService? = null,
    platformMetadataRegistry: MetadataRegistry? = null,
): Router {
    val router = Router.router(vertx)
    // 请求体必须在租户认证等异步中间件之前解析；每个 API 请求只执行一次 BodyHandler。
    router.route("/api/v1/*").handler(BodyHandler.create().setBodyLimit(10 * 1024 * 1024))
    listOf(
        "/api/v1/platform/auth/*",
        "/api/v1/platform/documents/*",
        "/api/v1/tenant/auth/*",
    ).forEach { path ->
        router.route(path).handler { context ->
            if ((context.body()?.length() ?: 0) > 16 * 1024) {
                context.response().setStatusCode(413).end()
            } else {
                context.next()
            }
        }
    }
    val snapshots = snapshotManager ?: MetadataRuntimeSnapshots(createRuntimeSnapshot(metadataRegistry, database))
    val behaviorRegistry = snapshots.current().behaviors

    router.get("/health/live").handler { ctx ->
        ctx.json(JsonObject().put("status", "UP").put("service", serviceName))
    }
    router.get("/health/ready").handler { ctx ->
        val readinessPools = listOfNotNull(database, platformDatabase)
        if (readinessPools.isEmpty()) {
            ctx.response().setStatusCode(503).end(
                JsonObject().put("status", "NOT_READY").put("database", "NOT_CONFIGURED").encode(),
            )
        } else {
            var checks: io.vertx.core.Future<Void> = io.vertx.core.Future.succeededFuture()
            readinessPools.forEach { pool ->
                checks = checks.compose {
                    pool.getConnection().compose { connection -> connection.close() }
                }
            }
            checks.onSuccess {
                ctx.json(
                    JsonObject()
                        .put("status", "READY")
                        .put("database", if (database == null) "TENANT_ROUTED" else "UP")
                        .put("platformDatabase", if (platformDatabase == null) "NOT_CONFIGURED" else "UP"),
                )
            }.onFailure { failure ->
                ctx.response().setStatusCode(503).end(
                    JsonObject()
                        .put("status", "NOT_READY")
                        .put("message", failure.message ?: "数据库连接失败")
                        .encode(),
                )
            }
        }
    }
    tenantAuthService?.let { tenantAuthentication ->
        val initializeTenantAdmin: (String, String, String, String) -> io.vertx.core.Future<Void> =
            { tenantCode, token, username, password ->
                platformTenant?.initializeTenantAdmin(tenantCode, token, username, password)
                    ?: io.vertx.core.Future.failedFuture("租户初始化服务不可用")
            }
        TenantAuthRoutes(tenantAuthentication, initializeTenantAdmin, secureCookies).register(router)
        val protectedPaths = buildList {
            add("/api/v1/documents")
            add("/api/v1/documents/*")
            add("/api/v1/number-rules")
            add("/api/v1/number-rules/*")
            add("/api/v1/references/*")
            add("/api/v1/metadata/*")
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
    registerDocumentRoutes(router, runtimeProvider = { snapshots.current().documentRuntime })
    registerBusinessRoutes(router, behaviorRegistry)
    platformDatabase?.let { controlPlane ->
        val resolvedPlatformMetadataRegistry = platformMetadataRegistry ?: MetadataRegistry.loadPlatformAll()
        val platformAuthService = PlatformAuthService(controlPlane, mfaEncryptionKey)
        val platformAuthRoutes = PlatformAuthRoutes(platformAuthService, secureCookies)
        platformAuthRoutes.register(router)

        val platformBehaviors = DocumentBehaviorRegistry.discover(
            resolvedPlatformMetadataRegistry,
            additionalInstances = listOfNotNull(platformTenant),
        )
        val reservedPlatformPrefixes = listOf(
            "/api/v1/platform/auth",
            "/api/v1/platform/documents",
            "/api/v1/platform/number-rules",
            "/api/v1/platform/references",
            "/api/v1/platform/metadata",
        )
        platformBehaviors.routes.forEach { route ->
            require(route.path.startsWith("/api/v1/platform/") &&
                reservedPlatformPrefixes.none { prefix ->
                    route.path == prefix || route.path.startsWith("$prefix/")
                }
            ) {
                "平台 DocType 自定义 API 必须使用未占用的平台 API 路径：${route.method} ${route.path}"
            }
        }
        val platformDocumentRuntime = DocumentRuntime(
            resolvedPlatformMetadataRegistry,
            PgDocumentStore(controlPlane, resolvedPlatformMetadataRegistry),
            behaviors = platformBehaviors,
            expectedScope = DocumentScope.PLATFORM,
        )

        val protectedPlatformPaths = listOf(
            "/api/v1/platform/documents",
            "/api/v1/platform/documents/*",
            "/api/v1/platform/number-rules",
            "/api/v1/platform/number-rules/*",
            "/api/v1/platform/references/*",
            "/api/v1/platform/metadata/*",
        )
        protectedPlatformPaths.forEach { path ->
            router.route(path).handler { context ->
                platformAuthRoutes.authenticateDocumentRequest(context)
                    .onSuccess { requestContext ->
                        if (requestContext == null) {
                            context.response().setStatusCode(401).end(
                                JsonObject().put("code", "PLATFORM_AUTH_REQUIRED")
                                    .put("message", "需要经过验证的平台管理员会话").encode(),
                            )
                        } else {
                            context.put("ztx.requestContext", requestContext)
                            context.next()
                        }
                    }
                    .onFailure {
                        context.response().setStatusCode(503).end(
                            JsonObject().put("code", "PLATFORM_AUTH_UNAVAILABLE")
                                .put("message", "平台认证服务暂不可用").encode(),
                        )
                    }
            }
        }

        router.get("/api/v1/platform/metadata/:doctype").handler { context ->
            val definition = runCatching {
                resolvedPlatformMetadataRegistry.get(context.pathParam("doctype") ?: "")
            }.getOrNull()
            if (definition == null) {
                context.response().setStatusCode(404).end()
            } else {
                context.json(
                    JsonObject()
                        .put("valid", true)
                        .put("metadata", resolvedPlatformMetadataRegistry.raw(definition.doctype))
                        .put("version", definition.version),
                )
            }
        }

        registerDocumentRoutes(router, { platformDocumentRuntime }, "/api/v1/platform")
        registerBusinessRoutes(
            router,
            platformBehaviors,
            expectedScope = DocumentScope.PLATFORM,
            requestContextProvider = platformAuthRoutes::authenticateDocumentRequest,
        )
    }
    return router
}
