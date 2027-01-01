package com.ztx.erp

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
import com.ztx.erp.runtime.TenantDatabaseNames
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import com.ztx.erp.runtime.registerBusinessRoutes
import com.ztx.erp.runtime.registerDocumentRoutes
import com.ztx.erp.runtime.loadPlatformFromDirectory
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.loadFromDirectory
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.http.HttpServer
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

private val logger = System.getLogger("com.ztx.erp.Main")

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
    val authCryptoExecutor = com.ztx.erp.auth.AuthCryptoExecutor(vertx)
    var databasePoolsForShutdown: com.ztx.erp.auth.DatabasePoolRegistry? = null
    var metadataWatcherForShutdown: MetadataFileWatcher? = null
    var httpServerForShutdown: HttpServer? = null
    val shutdownLock = Any()
    var shutdownFuture: Future<Void>? = null

    fun closeResources(): Future<Void> = synchronized(shutdownLock) {
        shutdownFuture ?: closeApplicationResources(
            closeMetadataWatcher = { metadataWatcherForShutdown?.close() },
            closeHttpServer = { httpServerForShutdown?.close() ?: Future.succeededFuture<Void>() },
            closeTenantPools = { databasePoolsForShutdown?.close() ?: Future.succeededFuture<Void>() },
            closePlatformPool = { Future.succeededFuture<Void>() },
            closeVertx = { authCryptoExecutor.close().compose { vertx.close() } },
        ).also { shutdownFuture = it }
    }

    Runtime.getRuntime().addShutdownHook(
        Thread({
            runCatching { closeResources().toCompletionStage().toCompletableFuture().join() }
                .onFailure { logger.log(System.Logger.Level.ERROR, "应用资源关闭失败", it) }
        }, "ztx-application-shutdown"),
    )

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
    val databasePoolRegistry = com.ztx.erp.auth.DatabasePoolRegistry(
        vertx,
        config.databaseHost,
        config.databasePort,
        config.databaseUser,
        config.databasePassword,
    )
    databasePoolRegistry.registerPermanent("platform:${config.platformDatabaseName}", platformDatabase)
    databasePoolsForShutdown = databasePoolRegistry

    // 启动时不连接任何租户业务库；每个请求通过租户会话解析出独立 Runtime。
    val snapshots = MetadataRuntimeSnapshots(createRuntimeSnapshot(metadataRegistry, null))
    val maintenanceJdbcUrl =
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres"
    val tenantDatabaseProvisioner = TenantDatabaseProvisioner(
        maintenanceJdbcUrl,
        config.databaseUser,
        config.databasePassword,
        metadataRegistry,
        config.flywayMode,
        config.schemaSyncMode,
    )
    val platformTenant = PlatformTenant(
        vertx,
        platformDatabase,
        tenantDatabaseProvisioner,
    )
    val tenantAuthService = TenantAuthService(
        vertx,
        platformDatabase,
        config.databaseHost,
        config.databasePort,
        config.databaseUser,
        config.databasePassword,
        cryptoExecutor = authCryptoExecutor,
        poolRegistry = databasePoolRegistry,
    ) { tenantPool ->
        val current = snapshots.current()
        checkNotNull(createRuntimeSnapshot(current.metadata, tenantPool, current.behaviors).documentRuntime)
    }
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
        authCryptoExecutor = authCryptoExecutor,
    )
    val metadataWatcher =
        if (config.metadataHotReloadEnabled) {
            val watcher = MetadataFileWatcher(metadataDirectory, snapshots) { updatedMetadata, previous ->
                createRuntimeSnapshot(updatedMetadata, null, previous.behaviors)
            }
            metadataWatcherForShutdown = watcher
            watcher.start()
        } else {
            null
        }
    if (metadataWatcher != null) {
        logger.log(System.Logger.Level.INFO, "Metadata 热更新已启用，监控目录：${metadataDirectory.toAbsolutePath().normalize()}")
    }

    val server = vertx.createHttpServer()
    httpServerForShutdown = server
    server.requestHandler(router)
    val listenFuture = server.listen(config.httpPort)
    listenFuture.onSuccess { logger.log(System.Logger.Level.INFO, "{0} Server listening on {1}", config.applicationName, it.actualPort()) }
    listenFuture.onFailure { failure ->
        handleServerListenFailure(
            failure = failure,
            closeResources = ::closeResources,
            exitProcess = { status -> System.exit(status) },
        )
    }
}

/**
 * 监听启动失败后，必须等待资源清理完成再退出；清理本身失败也不能阻止进程退出。
 * 将退出动作注入，使启动失败路径可在测试中验证，而不结束测试 JVM。
 */
internal fun handleServerListenFailure(
    failure: Throwable,
    closeResources: () -> Future<Void>,
    exitProcess: (Int) -> Unit,
) {
    logger.log(System.Logger.Level.ERROR, "HTTP Server 启动失败", failure)
    val cleanup = runCatching(closeResources).getOrElse { cleanupFailure ->
        Future.failedFuture<Void>(cleanupFailure)
    }
    cleanup.onComplete { closeResult ->
        if (closeResult.failed()) {
            logger.log(System.Logger.Level.ERROR, "HTTP Server 启动失败后的资源清理也失败", closeResult.cause())
        }
        exitProcess(1)
    }
}


/**
 * 按依赖顺序关闭应用资源。单个资源关闭失败不会阻止后续资源释放；
 * 全部步骤完成后再汇总并返回首个失败及其余 suppressed failures。
 */
internal fun closeApplicationResources(
    closeMetadataWatcher: () -> Unit,
    closeHttpServer: () -> Future<Void>,
    closeTenantPools: () -> Future<Void>,
    closePlatformPool: () -> Future<Void>,
    closeVertx: () -> Future<Void>,
): Future<Void> {
    var firstFailure: Throwable? = null

    fun recordFailure(resource: String, failure: Throwable) {
        val previous = firstFailure
        if (previous == null) {
            firstFailure = failure
        } else if (previous !== failure) {
            previous.addSuppressed(failure)
        }
        logger.log(System.Logger.Level.ERROR, "关闭 $resource 失败", failure)
    }

    try {
        closeMetadataWatcher()
    } catch (failure: Throwable) {
        recordFailure("Metadata Watcher", failure)
    }

    fun closeStep(resource: String, close: () -> Future<Void>): Future<Void> =
        try {
            close().recover { failure ->
                recordFailure(resource, failure)
                Future.succeededFuture<Void>()
            }
        } catch (failure: Throwable) {
            recordFailure(resource, failure)
            Future.succeededFuture<Void>()
        }

    return closeStep("HTTP Server", closeHttpServer)
        .compose { closeStep("租户连接池", closeTenantPools) }
        .compose { closeStep("平台连接池", closePlatformPool) }
        .compose { closeStep("Vert.x", closeVertx) }
        .compose {
            firstFailure?.let { failure ->
                Future.failedFuture<Void>(failure)
            } ?: Future.succeededFuture<Void>()
        }
}

/**
 * 受控部署准备只允许操作控制面注册表中 ACTIVE 的租户数据库。
 * 目标数据库名不是普通应用配置，也不能由业务 HTTP 请求指定。
 */
internal fun prepareTenantDatabase(config: AppConfig, databaseName: String, metadataRegistry: MetadataRegistry) {
    TenantDatabaseNames.requireValid(databaseName)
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

    TenantDatabaseProvisioner(
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres",
        config.databaseUser,
        config.databasePassword,
        metadataRegistry,
    ).prepareExistingForTenant(databaseName, tenantId, config.flywayMode, config.schemaSyncMode)
}

/**
 * 生产租户数据库必须通过 Flyway 校验，且不能存在尚未执行的迁移。
 */
internal fun validateTenantMigrations(migration: Flyway, databaseName: String) {
    migration.validate()
    val pending = migration.info().pending()
    require(pending.isEmpty()) {
        "租户数据库存在 ${pending.size} 个待执行 Flyway 迁移：$databaseName"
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
    authCryptoExecutor: com.ztx.erp.auth.AuthCryptoExecutor? = null,
): Router {
    val router = Router.router(vertx)
    router.route("/api/v1/*").handler { context ->
        val requestId = UUID.randomUUID().toString()
        context.put("ztx.requestId", requestId)
        context.response().putHeader("x-trace-id", requestId)
        context.next()
    }
    // 在读取/缓冲请求体时按路由应用上限；认证路由不能先缓冲通用 10 MiB 再检查 16 KiB。
    val restrictedBodyPaths = listOf(
        "/api/v1/platform/auth/",
        "/api/v1/platform/documents/",
        "/api/v1/tenant/auth/",
    )
    val standardBodyHandler = BodyHandler.create().setBodyLimit(10 * 1024 * 1024)
    val restrictedBodyHandler = BodyHandler.create().setBodyLimit(16 * 1024)
    val apiBodyRoute = router.route("/api/v1/*")
    apiBodyRoute.handler { context ->
        val path = context.normalizedPath()
        val bodyHandler = if (restrictedBodyPaths.any(path::startsWith)) {
            restrictedBodyHandler
        } else {
            standardBodyHandler
        }
        bodyHandler.handle(context)
    }
    apiBodyRoute.failureHandler { context ->
        if (context.statusCode() == 413) {
            com.ztx.erp.runtime.writeApiError(
                context,
                413,
                "REQUEST_BODY_TOO_LARGE",
                "请求体超过允许大小",
            )
        } else {
            context.next()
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
                System.getLogger("com.ztx.erp.Main").log(
                    System.Logger.Level.ERROR,
                    "Readiness database check failed",
                    failure,
                )
                ctx.response().setStatusCode(503).end(
                    JsonObject()
                        .put("status", "NOT_READY")
                        .put("message", "数据库连接暂时不可用")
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
        val tenantAuthRoutes = TenantAuthRoutes(tenantAuthentication, initializeTenantAdmin, secureCookies)
        tenantAuthRoutes.register(router)
        val protectedPaths = buildList {
            add("/api/v1/documents")
            add("/api/v1/documents/*")
            add("/api/v1/number-rules")
            add("/api/v1/number-rules/*")
            add("/api/v1/references/*")
            add("/api/v1/metadata/*")
            addAll(behaviorRegistry.routes.map { it.path })
        }
        tenantAuthRoutes.protect(router, protectedPaths)
    }
    router.get("/api/v1/metadata/:doctype").handler { ctx ->
        val snapshot = snapshots.current()
        val doctype = ctx.pathParam("doctype") ?: ""
        val definition = runCatching { snapshot.metadata.get(doctype) }.getOrNull()
        if (definition == null) {
            com.ztx.erp.runtime.writeApiError(ctx, 404, "METADATA_NOT_FOUND", "Metadata 不存在")
            return@handler
        }
        val requestContext = ctx.get<RequestContext>("ztx.requestContext")
        if (requestContext == null) {
            com.ztx.erp.runtime.writeApiError(ctx, 401, "AUTH_REQUIRED", "需要经过验证的企业会话")
            return@handler
        }
        val filteredMetadata = try {
            snapshot.metadata.raw(doctype, requestContext)
        } catch (failure: Throwable) {
            com.ztx.erp.runtime.writeFailure(ctx, failure)
            return@handler
        }
        ctx.response().putHeader("x-ztx-metadata-revision", snapshot.revision.toString())
        ctx.json(
            JsonObject()
                .put("valid", true)
                .put("metadata", filteredMetadata)
                .put("version", definition.version)
                .put("runtimeRevision", snapshot.revision),
        )
    }
    registerDocumentRoutes(router, runtimeProvider = { snapshots.current().documentRuntime })
    registerBusinessRoutes(router, behaviorRegistry)
    platformDatabase?.let { controlPlane ->
        val resolvedPlatformMetadataRegistry = platformMetadataRegistry ?: MetadataRegistry.loadPlatformAll()
        val platformAuthService = PlatformAuthService(
            vertx,
            controlPlane,
            mfaEncryptionKey,
            cryptoExecutor = authCryptoExecutor ?: com.ztx.erp.auth.AuthCryptoExecutor(vertx),
        )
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
                            com.ztx.erp.runtime.writeApiError(
                                context,
                                401,
                                "PLATFORM_AUTH_REQUIRED",
                                "需要经过验证的平台管理员会话",
                            )
                        } else {
                            context.put("ztx.requestContext", requestContext)
                            context.next()
                        }
                    }
                    .onFailure { failure ->
                        com.ztx.erp.runtime.writeApiError(
                            context,
                            503,
                            "PLATFORM_AUTH_UNAVAILABLE",
                            "平台认证服务暂不可用",
                            failure = failure,
                        )
                    }
            }
        }

        router.get("/api/v1/platform/metadata/:doctype").handler { context ->
            val definition = runCatching {
                resolvedPlatformMetadataRegistry.get(context.pathParam("doctype") ?: "")
            }.getOrNull()
            if (definition == null) {
                com.ztx.erp.runtime.writeApiError(context, 404, "METADATA_NOT_FOUND", "Metadata 不存在")
            } else {
                val requestContext = context.get<RequestContext>("ztx.requestContext")
                if (requestContext == null) {
                    com.ztx.erp.runtime.writeApiError(
                        context,
                        401,
                        "PLATFORM_AUTH_REQUIRED",
                        "需要经过验证的平台管理员会话",
                    )
                    return@handler
                }
                val filteredMetadata = try {
                    resolvedPlatformMetadataRegistry.raw(definition.doctype, requestContext)
                } catch (failure: Throwable) {
                    com.ztx.erp.runtime.writeFailure(context, failure)
                    return@handler
                }
                context.json(
                    JsonObject()
                        .put("valid", true)
                        .put("metadata", filteredMetadata)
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
