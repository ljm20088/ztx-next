package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Tuple
import java.util.UUID

interface ExternalReferenceProvider {
    val targets: Set<String>

    fun exists(
        target: String,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean>
}

class ExternalReferenceRegistry private constructor(
    private val providers: Map<String, ExternalReferenceProvider>,
) {
    fun targets(): Set<String> = providers.keys

    fun exists(
        target: String,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean> =
        providers[target]?.exists(target, id, context)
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
) : ExternalReferenceProvider {
    override val targets: Set<String> = tables.keys

    init {
        tables.values.forEach { table ->
            require(table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                "外部 Link 表映射不合法：$table"
            }
        }
    }

    override fun exists(
        target: String,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean> {
        val table = tables[target] ?: return Future.failedFuture("外部 Link 目标未注册：$target")
        val quoted = table.split(".").joinToString(".") { "\"$it\"" }
        val sql = "SELECT 1 FROM $quoted WHERE id = $1 AND tenant_id = $2"
        return pool.preparedQuery(sql).execute(Tuple.of(id, context.tenantId)).map { rows -> rows.size() > 0 }
    }
}
