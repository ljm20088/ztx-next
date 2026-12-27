package com.ztx.erp.demo

import com.ztx.erp.AppConfig
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.PgDocumentStore
import com.ztx.erp.runtime.PgExternalReferenceProvider
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Vertx
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import io.vertx.sqlclient.Tuple
import java.time.LocalDate
import java.util.UUID

private const val DATASET = "ztx-basic-demo"
private const val VERSION = "v1"
private val CURRENCY = "00000000-0000-0000-0000-000000000102"
private val UNIT = "00000000-0000-0000-0000-000000000104"

fun main(args: Array<String>) {
    require(args.size in 1..2 && args[0] in setOf("seed", "reset")) {
        "用法：demoDataSeed [tenant-code] 或 demoDataReset [tenant-code]"
    }
    val config = AppConfig.load()
    DemoDatasetSafety.requireDevelopmentProfile(config.profile)

    if (args.size == 1) {
        runDemoTenantDataset(args[0], config)
        return
    }
    DemoDatasetSafety.requireLocalDatabaseHost(config.databaseHost)
    DemoDatasetSafety.requirePlatformDatabaseName(config.platformDatabaseName)

    val vertx = Vertx.vertx()
    val platformPool = createPool(
        vertx,
        config.databaseHost,
        config.databasePort,
        config.platformDatabaseName,
        config.databaseUser,
        config.databasePassword,
    )
    var tenantPool: Pool? = null
    try {
        val requestedCode = args.getOrNull(1)?.trim()?.lowercase()
        val tenantQuery = if (requestedCode == null) {
            platformPool.preparedQuery(
                """
                SELECT tenant_code AS code, database_name
                FROM platform.tenant
                WHERE status = 'ACTIVE'
                ORDER BY created_at
                """.trimIndent(),
            ).execute()
        } else {
            require(requestedCode.matches(Regex("[a-z][a-z0-9_-]{1,39}"))) { "租户编码格式不正确" }
            platformPool.preparedQuery(
                """
                SELECT tenant_code AS code, database_name
                FROM platform.tenant
                WHERE status = 'ACTIVE' AND tenant_code = $1
                """.trimIndent(),
            ).execute(Tuple.of(requestedCode))
        }
        val tenants = tenantQuery.toCompletionStage().toCompletableFuture().join()
        require(tenants.size() == 1) {
            if (requestedCode == null) {
                "当前有 ${tenants.size()} 个 ACTIVE 租户；请在命令中明确指定租户编码"
            } else {
                "找不到唯一的 ACTIVE 租户：$requestedCode"
            }
        }
        val tenantRow = tenants.first()
        val tenantCode = tenantRow.getString("code")
        val databaseName = tenantRow.getString("database_name")
        DemoDatasetSafety.requireTenantDatabaseName(databaseName)

        val pool = createPool(
            vertx,
            config.databaseHost,
            config.databasePort,
            databaseName,
            config.databaseUser,
            config.databasePassword,
        )
        tenantPool = pool
        val metadata = MetadataRegistry.loadAll()
        val runtime = DocumentRuntime(
            metadata,
            PgDocumentStore(pool, metadata),
            ExternalReferenceRegistry.of(listOf(
                PgExternalReferenceProvider(
                    pool,
                    mapOf("Currency" to "md.currency", "Unit" to "md.unit"),
                    displayFields = mapOf("Currency" to "currency_code", "Unit" to "unit_code"),
                ),
            )),
            DocumentBehaviorRegistry.discover(metadata),
        )
        val tenant = pool.preparedQuery(
            "SELECT id FROM platform.tenant_info WHERE code = $1",
        ).execute(Tuple.of(tenantCode)).toCompletionStage().toCompletableFuture().join().firstOrNull()
            ?: error("租户数据库身份信息不匹配：$tenantCode")
        val admin = pool.preparedQuery(
            """
            SELECT id
            FROM iam.tenant_user
            WHERE role = 'TENANT_ADMIN' AND status = 'ACTIVE' AND disabled_at IS NULL
            ORDER BY created_at
            LIMIT 1
            """.trimIndent(),
        ).execute().toCompletionStage().toCompletableFuture().join().firstOrNull()
            ?: error("租户演示数据需要先初始化 TENANT_ADMIN")
        val context = RequestContext(
            tenant.getUUID("id"),
            admin.getUUID("id"),
            UUID.randomUUID().toString(),
        )
        if (args[0] == "seed") seed(pool, runtime, context) else reset(pool, context)
        println("目标租户：$tenantCode")
    } finally {
        tenantPool?.close()?.toCompletionStage()?.toCompletableFuture()?.join()
        platformPool.close().toCompletionStage().toCompletableFuture().join()
        vertx.close().toCompletionStage().toCompletableFuture().join()
    }
}

private fun createPool(
    vertx: Vertx,
    host: String,
    port: Int,
    database: String,
    username: String,
    password: String,
): Pool {
    val options = PgConnectOptions()
        .setHost(host)
        .setPort(port)
        .setDatabase(database)
        .setUser(username)
        .setPassword(password)
    return PgBuilder.pool()
        .with(PoolOptions().setMaxSize(3))
        .connectingTo(options)
        .using(vertx)
        .build()
}

internal fun seed(pool: Pool, runtime: DocumentRuntime, context: RequestContext) {
    val suppliers = (1..8).map { index ->
        createOnce(pool, runtime, context, "Supplier", "supplier-$index", JsonObject()
            .put("supplier_code", "DEMO-SUP-%03d".format(index))
            .put("supplier_name", listOf("华东精密制造", "宏达工业材料", "新科电子元件", "远洋机电", "恒信金属", "联创塑胶", "瑞丰包装", "嘉禾工业")[index - 1] + if (index == 8) "（长名称演示供应商）" else "")
            .put("payment_terms", listOf("月结 30 天", "货到付款", "预付 30%，余款发货前支付", "月结 45 天")[index % 4])
            .put("status", "Active"))
    }
    val items = (1..12).map { index ->
        createOnce(pool, runtime, context, "Item", "item-$index", JsonObject()
            .put("item_code", "DEMO-ITEM-%03d".format(index))
            .put("item_name", listOf("不锈钢板材", "精密轴承", "工业连接器", "铝合金型材", "控制模块", "密封圈", "包装纸箱", "电机组件", "传感器", "紧固件", "线束组件", "定制加工服务")[index - 1])
            .put("item_type", listOf("Raw Material", "Component", "Finished Good", "Service")[index % 4])
            .put("description", if (index == 12) "演示长描述：用于验证物料描述在列表、表单和详情区域中的换行与溢出处理。" else "ZTX 演示物料"))
    }
    for (index in 1..24) {
        val supplier = suppliers[(index - 1) % suppliers.size]
        val itemA = items[(index - 1) % items.size]
        val itemB = items[index % items.size]
        val date = LocalDate.of(2026, 1, 1).plusDays((index * 7).toLong())
        createOnce(pool, runtime, context, "Purchase Order", "purchase-order-$index", JsonObject()
            .put("supplier", supplier.getString("id"))
            .put("order_date", date.toString())
            .put("delivery_date", date.plusDays(21).toString())
            .put("currency", CURRENCY)
            .put("items", JsonArray()
                .add(JsonObject().put("item", itemA.getString("id")).put("description", itemA.getString("item_name"))
                    .put("unit", UNIT).put("quantity", (index * 3).toBigDecimal()).put("unit_price", (12.5 + index).toBigDecimal()))
                .add(JsonObject().put("item", itemB.getString("id")).put("description", itemB.getString("item_name"))
                    .put("unit", UNIT).put("quantity", (index * 2).toBigDecimal()).put("unit_price", (8.25 + index / 2.0).toBigDecimal()))))
    }
    println("演示数据已准备：供应商 ${suppliers.size}，物料 ${items.size}，采购订单 24（每单 2 行）。数据集：$DATASET/$VERSION")
}

private fun createOnce(
    pool: Pool,
    runtime: DocumentRuntime,
    context: RequestContext,
    doctype: String,
    seedKey: String,
    data: JsonObject,
): JsonObject {
    val existing = pool.preparedQuery(
        "SELECT doctype, document_id FROM platform.demo_dataset_record WHERE dataset_key=$1 AND dataset_version=$2 AND tenant_id=$3 AND seed_key=$4"
    ).execute(Tuple.of(DATASET, VERSION, context.tenantId, seedKey)).toCompletionStage().toCompletableFuture().join()
    if (existing.size() > 0) {
        val row = existing.first()
        require(row.getString("doctype") == doctype) { "演示数据登记类型不匹配：$seedKey" }
        return runtime.get(doctype, row.getUUID("document_id").toString(), context)
            .toCompletionStage().toCompletableFuture().join()
            ?: error("演示数据登记记录指向不存在的文档：$seedKey；请先执行 demoDataReset")
    }
    val created = runtime.create(doctype, data, context).toCompletionStage().toCompletableFuture().join()
    pool.preparedQuery(
        "INSERT INTO platform.demo_dataset_record(dataset_key,dataset_version,seed_key,tenant_id,doctype,document_id) VALUES($1,$2,$3,$4,$5,$6)"
    ).execute(Tuple.of(DATASET, VERSION, seedKey, context.tenantId, doctype, UUID.fromString(created.getString("id"))))
        .toCompletionStage().toCompletableFuture().join()
    return created
}

internal fun reset(pool: Pool, context: RequestContext) {
    val rows = pool.preparedQuery(
        "SELECT doctype, document_id FROM platform.demo_dataset_record WHERE dataset_key=$1 AND dataset_version=$2 AND tenant_id=$3 ORDER BY CASE doctype WHEN 'Purchase Order' THEN 1 WHEN 'Item' THEN 2 ELSE 3 END"
    ).execute(Tuple.of(DATASET, VERSION, context.tenantId)).toCompletionStage().toCompletableFuture().join()
    pool.withTransaction<Void> { connection ->
        var chain: io.vertx.core.Future<Void> = io.vertx.core.Future.succeededFuture()
        rows.forEach { row ->
            val table = when (row.getString("doctype")) {
                "Supplier" -> "\"md\".\"supplier\""
                "Item" -> "\"md\".\"item\""
                "Purchase Order" -> "\"pur\".\"purchase_order\""
                else -> throw IllegalStateException("拒绝删除未知演示 DocType：${row.getString("doctype")}")
            }
            chain = chain.compose {
                connection.preparedQuery("DELETE FROM $table WHERE id=$1")
                    .execute(Tuple.of(row.getUUID("document_id"))).mapEmpty()
            }
        }
        chain.compose {
            connection.preparedQuery(
                "DELETE FROM platform.demo_dataset_record WHERE dataset_key=$1 AND dataset_version=$2 AND tenant_id=$3"
            ).execute(Tuple.of(DATASET, VERSION, context.tenantId)).mapEmpty()
        }
    }.toCompletionStage().toCompletableFuture().join()
    println("演示数据已重置：删除登记文档 ${rows.size()} 条；仅影响数据集 $DATASET/$VERSION。")
}
