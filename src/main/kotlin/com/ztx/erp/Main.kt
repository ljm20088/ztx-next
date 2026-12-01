package com.ztx.erp

import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import org.flywaydb.core.Flyway

fun main() {
    val config = AppConfig.load()

    val flyway = Flyway.configure()
    flyway.dataSource(
        "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/${config.databaseName}",
        config.databaseUser,
        config.databasePassword,
    )
    flyway.locations("classpath:db/migration")
    flyway.schemas("platform")
    flyway.defaultSchema("platform")
    val migration = flyway.load()
    migration.migrate()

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
    server.requestHandler(createRouter(vertx, database, config.serviceName))
    val listenFuture = server.listen(config.httpPort)
    listenFuture.onSuccess {
        println("${config.applicationName} Server listening on ${it.actualPort()}")
    }
    listenFuture.onFailure {
        System.err.println("Unable to start ${config.applicationName} Server: ${it.message}")
        vertx.close()
    }
}

internal fun createRouter(
    vertx: Vertx,
    database: Pool? = null,
    serviceName: String = "ztx-erp",
): Router {
    val router = Router.router(vertx)
    router.get("/health/live").handler { ctx ->
        val body = JsonObject()
        body.put("status", "UP")
        body.put("service", serviceName)
        ctx.json(body)
    }
    router.get("/health/ready").handler { ctx ->
        if (database == null) {
            val response = ctx.response()
            response.setStatusCode(503)
            response.putHeader("content-type", "application/json")
            val body = JsonObject()
            body.put("status", "NOT_READY")
            body.put("database", "NOT_CONFIGURED")
            response.end(body.encode())
        } else {
            val connectionFuture = database.getConnection()
            connectionFuture.onSuccess { connection ->
                connection.close()
                val body = JsonObject()
                body.put("status", "READY")
                body.put("database", "UP")
                ctx.json(body)
            }
            connectionFuture.onFailure { failure ->
                val response = ctx.response()
                response.setStatusCode(503)
                response.putHeader("content-type", "application/json")
                val body = JsonObject()
                body.put("status", "NOT_READY")
                body.put("database", "DOWN")
                body.put("message", failure.message)
                response.end(body.encode())
            }
        }
    }
    router.get("/api/v1/metadata/purchase_order").handler { ctx ->
        val stream =
            ApplicationResources::class.java.getResourceAsStream(
                "/apps/purchase/purchase_order/purchase_order.json",
            )
        if (stream == null) {
            ctx.response().setStatusCode(404).end()
            return@handler
        }
        val metadata = stream.bufferedReader().use { it.readText() }
        try {
            val parsed = JsonObject(metadata)
            require(parsed.getString("doctype") == "Purchase Order")
            require((parsed.getJsonArray("fields")?.size() ?: 0) > 0)
            val body = JsonObject()
            body.put("valid", true)
            body.put("metadata", parsed)
            ctx.json(body)
        } catch (failure: Exception) {
            val response = ctx.response()
            response.setStatusCode(422)
            response.putHeader("content-type", "application/json")
            val body = JsonObject()
            body.put("valid", false)
            body.put("message", failure.message)
            response.end(body.encode())
        }
    }
    return router
}

internal object ApplicationResources
