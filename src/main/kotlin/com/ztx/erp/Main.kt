package com.ztx.erp

import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.PgDocumentStore
import com.ztx.erp.runtime.PgExternalReferenceProvider
import com.ztx.erp.runtime.SchemaSynchronizer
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

fun main(args: Array<String>) {
    val config = AppConfig.load()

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

    val metadataRegistry = MetadataRegistry.loadAll()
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

    // 部署任务只执行 Flyway 与 DocType Schema 准备，不启动 HTTP Server。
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

    val server = vertx.createHttpServer()
    server.requestHandler(createRouter(vertx, database, config.serviceName, metadataRegistry))
    val listenFuture = server.listen(config.httpPort)
    listenFuture.onSuccess { println("${config.applicationName} Server listening on ${it.actualPort()}") }
    listenFuture.onFailure {
        System.err.println("Unable to start ${config.applicationName} Server: ${it.message}")
        vertx.close()
    }
}

internal fun createRouter(
    vertx: Vertx,
    database: Pool? = null,
    serviceName: String = "ztx-erp",
    metadataRegistry: MetadataRegistry = MetadataRegistry.loadAll(),
): Router {
    val router = Router.router(vertx)
    val behaviorRegistry = DocumentBehaviorRegistry.discover(metadataRegistry)
    val documentRuntime =
        database?.let {
            DocumentRuntime(
                metadataRegistry,
                PgDocumentStore(it, metadataRegistry),
                externalReferences =
                    ExternalReferenceRegistry.of(
                        listOf(PgExternalReferenceProvider(
                            it,
                            mapOf("Currency" to "md.currency", "Unit" to "md.unit"),
                            displayFields = mapOf("Currency" to "currency_code", "Unit" to "unit_code"),
                            searchFields = mapOf(
                                "Currency" to listOf("currency_code", "currency_name"),
                                "Unit" to listOf("unit_code", "unit_name"),
                            ),
                        )),
                    ),
                behaviors = behaviorRegistry,
            )
        }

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
                ctx.json(JsonObject().put("status", "READY").put("database", "UP"))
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
    router.get("/api/v1/metadata/:doctype").handler { ctx ->
        val doctype = ctx.pathParam("doctype") ?: ""
        val definition = runCatching { metadataRegistry.get(doctype) }.getOrNull()
        if (definition == null) {
            ctx.response().setStatusCode(404).end()
            return@handler
        }
        ctx.json(
            JsonObject()
                .put("valid", true)
                .put("metadata", metadataRegistry.raw(doctype))
                .put("version", definition.version),
        )
    }
    registerDocumentRoutes(router, documentRuntime)
    registerBusinessRoutes(router, behaviorRegistry)
    return router
}
