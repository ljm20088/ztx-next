package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Tuple
import java.util.UUID

interface ExternalReferenceProvider {
    val targets: Set<String>

    fun exists(target: String, id: UUID, context: RequestContext): Future<Boolean>

    fun search(target: String, query: String, limit: Int, context: RequestContext): Future<JsonArray> =
        Future.succeededFuture(JsonArray())

    fun getOption(target: String, id: UUID, context: RequestContext): Future<JsonObject?> =
        Future.succeededFuture(null)
}

class ExternalReferenceRegistry private constructor(
    private val providers: Map<String, ExternalReferenceProvider>,
) {
    fun targets(): Set<String> = providers.keys

    fun exists(target: String, id: UUID, context: RequestContext): Future<Boolean> =
        providers[target]?.exists(target, id, context)
            ?: Future.failedFuture("未注册外部 Link 提供者：$target")

    fun search(target: String, query: String, limit: Int, context: RequestContext): Future<JsonArray> =
        providers[target]?.search(target, query, limit, context)
            ?: Future.failedFuture("未注册外部 Link 提供者：$target")

    fun getOption(target: String, id: UUID, context: RequestContext): Future<JsonObject?> =
        providers[target]?.getOption(target, id, context)
            ?: Future.failedFuture("未注册外部 Link 提供者：$target")

    companion object {
        fun empty(): ExternalReferenceRegistry = ExternalReferenceRegistry(emptyMap())

        fun of(providers: Collection<ExternalReferenceProvider>): ExternalReferenceRegistry {
            val registrations = providers.flatMap { provider -> provider.targets.map { it to provider } }
            val duplicates = registrations.groupBy { it.first }.filterValues { it.size > 1 }.keys
            require(duplicates.isEmpty()) { "外部 Link 提供者重复注册：" + duplicates.sorted().joinToString() }
            return ExternalReferenceRegistry(registrations.toMap())
        }
    }
}

class PgExternalReferenceProvider(
    private val pool: Pool,
    private val tables: Map<String, String>,
    private val displayFields: Map<String, String> = emptyMap(),
    private val searchFields: Map<String, List<String>> = emptyMap(),
) : ExternalReferenceProvider {
    override val targets: Set<String> = tables.keys

    init {
        tables.values.forEach { table ->
            require(table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                "外部 Link 表映射不合法：$table"
            }
        }
        displayFields.forEach { (target, field) ->
            require(target in tables && field.matches(Regex("[a-z][a-z0-9_]*"))) {
                "外部 Link 显示字段映射不合法：$target.$field"
            }
        }
        searchFields.forEach { (target, fields) ->
            require(target in tables && fields.isNotEmpty() && fields.all { it.matches(Regex("[a-z][a-z0-9_]*")) }) {
                "外部 Link 搜索字段映射不合法：$target"
            }
        }
    }

    override fun exists(target: String, id: UUID, context: RequestContext): Future<Boolean> {
        if (context.scope != DocumentScope.TENANT) {
            return Future.failedFuture("平台 Runtime 不允许查询企业外部 Link")
        }
        val table = tables[target] ?: return Future.failedFuture("外部 Link 目标未注册：$target")
        val quoted = table.split(".").joinToString(".") { "\"$it\"" }
        val sql = "SELECT 1 FROM $quoted WHERE id = $1"
        return pool.preparedQuery(sql).execute(Tuple.of(id)).map { rows -> rows.size() > 0 }
    }

    override fun search(target: String, query: String, limit: Int, context: RequestContext): Future<JsonArray> {
        if (context.scope != DocumentScope.TENANT) {
            return Future.failedFuture("平台 Runtime 不允许查询企业外部 Link")
        }
        val table = tables[target] ?: return Future.failedFuture("外部 Link 目标未注册：$target")
        val display = displayFields[target] ?: return Future.failedFuture("外部 Link 未配置显示字段：$target")
        val searchable = searchFields[target] ?: listOf(display)
        val quotedTable = table.split(".").joinToString(".") { "\"$it\"" }
        val conditions = searchable.joinToString(" OR ") { "\"$it\" ILIKE $1 ESCAPE '!'" }
        val sql = "SELECT id, \"$display\" AS label FROM $quotedTable WHERE ($conditions) ORDER BY \"$display\" LIMIT $2"
        return pool.preparedQuery(sql).execute(Tuple.of("%" + escapeLikePattern(query.trim()) + "%", limit)).map { rows ->
            JsonArray().also { options ->
                rows.forEach { row ->
                    val id = row.getUUID("id").toString()
                    options.add(JsonObject().put("id", id).put("label", row.getValue("label")?.toString() ?: id))
                }
            }
        }
    }

    override fun getOption(target: String, id: UUID, context: RequestContext): Future<JsonObject?> {
        if (context.scope != DocumentScope.TENANT) {
            return Future.failedFuture("平台 Runtime 不允许查询企业外部 Link")
        }
        val table = tables[target] ?: return Future.failedFuture("外部 Link 目标未注册：$target")
        val display = displayFields[target] ?: return Future.failedFuture("外部 Link 未配置显示字段：$target")
        val quotedTable = table.split(".").joinToString(".") { "\"$it\"" }
        val sql = "SELECT id, \"$display\" AS label FROM $quotedTable WHERE id = $1"
        return pool.preparedQuery(sql).execute(Tuple.of(id)).map { rows ->
            rows.firstOrNull()?.let {
                JsonObject().put("id", it.getUUID("id").toString()).put("label", it.getValue("label")?.toString())
            }
        }
    }
}
