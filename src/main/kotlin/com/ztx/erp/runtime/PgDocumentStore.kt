package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.pgclient.PgException
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Row
import io.vertx.sqlclient.SqlConnection
import io.vertx.sqlclient.Tuple
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID

private const val MAX_UNPAGED_ROWS = 5_000
private const val MAX_LINK_DISPLAY_BATCH_SIZE = 1_000

private data class LinkDisplayBinding(
    val fieldName: String,
    val targetTable: String,
    val displayColumn: String,
)

internal fun escapeLikePattern(value: String): String =
    value.replace("!", "!!").replace("%", "!%").replace("_", "!_")

class PgDocumentStore(
    private val pool: Pool,
    private val metadata: MetadataRegistry,
) : DocumentStore {

    override fun exists(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean> {
        val sql = "SELECT 1 FROM ${tableName(definition.table)} WHERE id = $1"
        return pool.preparedQuery(sql).execute(Tuple.of(id)).map { rows -> rows.size() > 0 }
    }

    override fun existingIds(
        doctype: String,
        definition: DocumentDefinition,
        ids: Set<UUID>,
        context: RequestContext,
    ): Future<Set<UUID>> {
        if (ids.isEmpty()) return Future.succeededFuture(emptySet())
        var result: Future<Set<UUID>> = Future.succeededFuture(emptySet())
        ids.toList().chunked(MAX_LINK_DISPLAY_BATCH_SIZE).forEach { batch ->
            val placeholders = batch.indices.joinToString(", ") { "\\$${it + 1}" }
            val sql = "SELECT id FROM ${tableName(definition.table)} WHERE id IN ($placeholders)"
            val parameters = Tuple.tuple()
            batch.forEach(parameters::addValue)
            result = result.compose { found ->
                pool.preparedQuery(sql).execute(parameters).map { rows ->
                    found + rows.map { row -> row.getUUID("id") }.toSet()
                }
            }
        }
        return result
    }
    override fun create(
        doctype: String,
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject> {
        val id = UUID.randomUUID()
        val now = OffsetDateTime.now()
        val fields = definition.fields.filter { it.type != "Table" && data.containsKey(it.name) }
        val columns =
            listOf(
                "id",
                "version",
                "created_by",
                "created_at",
                "modified_by",
                "modified_at",
            ) + fields.map(::columnName)
        val values =
            Tuple
                .tuple()
                .addValue(id)
                .addValue(1L)
                .addValue(context.userId)
                .addValue(now)
                .addValue(context.userId)
                .addValue(now)
        fields.forEach { field ->
            values.addValue(databaseValue(field, data.getValue(field.name)))
        }
        val placeholders = columns.indices.joinToString(", ") { placeholder(it + 1) }
        val sql =
            "INSERT INTO ${tableName(definition.table)} " +
                "(${columns.joinToString(", ") { quoteIdentifier(it) }}) " +
                "VALUES ($placeholders) RETURNING *"
        val transaction =
            pool.withTransaction<JsonObject> { connection ->
                connection.preparedQuery(sql).execute(values).compose { rows ->
                    val document = documentJson(rows.first(), definition)
                    saveChildren(connection, definition, id, data, preserveIds = false).map { children ->
                        children.forEach { (field, items) -> document.put(field, items) }
                        document
                    }
                }
            }
        return mapUniqueConstraintFailure(
            transaction.compose { created: JsonObject ->
                get(doctype, definition, id, context).map { loaded: JsonObject? -> loaded ?: created }
            },
            definition,
        )
    }

    override fun get(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<JsonObject?> {
        val sql = "SELECT * FROM ${tableName(definition.table)} WHERE id = $1"
        return pool.preparedQuery(sql).execute(Tuple.of(id)).compose { rows ->
            val row = rows.firstOrNull()
            if (row == null) {
                Future.succeededFuture<JsonObject?>(null)
            } else {
                addLinkDisplays(definition.fields, listOf(documentJson(row, definition))).compose { documents ->
                    loadChildren(definition, id, documents.first(), context).map { it as JsonObject? }
                }
            }
        }
    }

    override fun update(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject?> {
        val fields = definition.fields.filter { it.type != "Table" && data.containsKey(it.name) }
        val values = Tuple.tuple()
        fields.forEach { field ->
            values.addValue(databaseValue(field, data.getValue(field.name)))
        }
        values
            .addValue(context.userId)
            .addValue(OffsetDateTime.now())
            .addValue(id)
            .addValue(version)
        val assignments =
            fields.mapIndexed { index, field ->
                "${quoteIdentifier(columnName(field))} = ${placeholder(index + 1)}"
            } +
                listOf(
                    "modified_by = ${placeholder(fields.size + 1)}",
                    "modified_at = ${placeholder(fields.size + 2)}",
                    "version = version + 1",
                )
        val sql =
            "UPDATE ${tableName(definition.table)} SET ${assignments.joinToString(", ")} " +
                "WHERE id = ${placeholder(fields.size + 3)} " +
                "AND version = ${placeholder(fields.size + 4)} RETURNING *"
        val transaction =
            pool.withTransaction<JsonObject?> { connection ->
                connection.preparedQuery(sql).execute(values).compose { rows ->
                    val row = rows.firstOrNull()
                    if (row == null) {
                        Future.succeededFuture<JsonObject?>(null)
                    } else {
                        val document = documentJson(row, definition)
                        saveChildren(connection, definition, id, data, preserveIds = true).map { children ->
                            children.forEach { (field, items) -> document.put(field, items) }
                            document
                        }
                    }
                }
            }
        return mapUniqueConstraintFailure(
            transaction.compose { updated: JsonObject? ->
                if (updated == null) {
                    Future.succeededFuture<JsonObject?>(null)
                } else {
                    get(doctype, definition, id, context)
                }
            },
            definition,
        )
    }

    override fun delete(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        context: RequestContext,
    ): Future<Boolean> {
        val sql =
            "DELETE FROM ${tableName(definition.table)} " +
                "WHERE id = $1 AND version = $2"
        return pool.preparedQuery(sql).execute(Tuple.of(id, version))
            .map { it.rowCount() > 0 }
    }

    override fun list(
        doctype: String,
        definition: DocumentDefinition,
        page: Int,
        pageSize: Int,
        query: DocumentListQuery,
        context: RequestContext,
    ): Future<JsonObject> {
        val parameters = mutableListOf<Any?>()
        fun bind(value: Any?): String {
            parameters.add(value)
            return "$" + parameters.size
        }
        fun referenceExpression(field: FieldDefinition): String? {
            if (field.type != "Link") return null
            val target = metadata.find(field.target.orEmpty()) ?: return null
            val displayField = target.displayField ?: return null
            return "(SELECT link_target.${quoteIdentifier(columnName(target.field(displayField) ?: return null))} FROM ${tableName(target.table)} link_target " +
                "WHERE link_target.id = t.${quoteIdentifier(columnName(field))})"
        }
        fun textExpression(fieldName: String): String {
            val field = definition.field(fieldName) ?: throw IllegalArgumentException("未知列表字段：$fieldName")
            return referenceExpression(field) ?: "t.${quoteIdentifier(columnName(field))}::text"
        }
        fun sortExpression(fieldName: String): String {
            if (fieldName == "modified_at" || fieldName == "created_at") return "t.${quoteIdentifier(fieldName)}"
            val field = definition.field(fieldName) ?: throw IllegalArgumentException("未知列表字段：$fieldName")
            return referenceExpression(field) ?: "t.${quoteIdentifier(columnName(field))}"
        }

        val conditions = mutableListOf<String>()
        if (!query.search.isNullOrBlank()) {
            val fields = query.searchFields.ifEmpty { definition.searchFields.ifEmpty { definition.listFields } }
                .filter { definition.field(it) != null }
            if (fields.isNotEmpty()) {
                val parameter = bind("%" + escapeLikePattern(query.search.trim()) + "%")
                conditions += fields.joinToString(" OR ", prefix = "(", postfix = ")") { field ->
                    textExpression(field) + " ILIKE " + parameter + " ESCAPE '!'"
                }
            }
        }
        fun compileFilter(node: JsonObject): String? {
            when (node.getString("type")) {
                "group" -> {
                    val logic = if (node.getString("logic")?.equals("or", true) == true) " OR " else " AND "
                    val children = node.getJsonArray("children") ?: JsonArray()
                    val expressions = children.mapNotNull { child -> compileFilter(child as JsonObject) }
                    if (expressions.isEmpty()) return null
                    return expressions.joinToString(logic, prefix = "(", postfix = ")")
                }
                "condition" -> {
                    val fieldName = node.getString("field") ?: throw IllegalArgumentException("筛选条件缺少字段")
                    val field = definition.field(fieldName)
                        ?: throw IllegalArgumentException("未知筛选字段：$fieldName")
                    val expression = "t.${quoteIdentifier(columnName(field))}"
                    val operator = node.getString("operator") ?: throw IllegalArgumentException("筛选条件缺少操作符")
                    return when (operator) {
                        "is_set" -> "$expression IS NOT NULL"
                        "is_not_set" -> "$expression IS NULL"
                        "eq", "ne", "gt", "gte", "lt", "lte" -> {
                            val symbol = when (operator) {
                                "eq" -> "="; "ne" -> "<>"; "gt" -> ">"; "gte" -> ">="; "lt" -> "<"; else -> "<="
                            }
                            val raw = node.getValue("value")
                            val value = when (field?.type) {
                                "Date" -> LocalDate.parse(raw.toString())
                                "Link" -> UUID.fromString(raw.toString())
                                "Money", "Quantity", "Decimal" -> BigDecimal(raw.toString())
                                else -> raw.toString()
                            }
                            "$expression $symbol ${bind(value)}"
                        }
                        "contains", "starts_with", "ends_with" -> {
                            val raw = escapeLikePattern(node.getValue("value").toString())
                            val pattern = when (operator) {
                                "starts_with" -> raw + "%"
                                "ends_with" -> "%" + raw
                                else -> "%" + raw + "%"
                            }
                            "$expression ILIKE ${bind(pattern)} ESCAPE '!'"
                        }
                        "in" -> {
                            val values = node.getJsonArray("value") ?: throw IllegalArgumentException("in 操作符的值必须是数组")
                            val placeholders = values.map { value -> bind(value.toString()) }
                            "$expression IN (${placeholders.joinToString(", ")})"
                        }
                        else -> throw IllegalArgumentException("不支持的筛选操作符：$operator")
                    }
                }
                else -> throw IllegalArgumentException("未知筛选条件节点类型")
            }
        }
        query.filters?.let { filter ->
            compileFilter(filter)?.let { conditions += it }
        }
        if (!query.filterField.isNullOrBlank() && !query.filterValue.isNullOrBlank()) {
            conditions += textExpression(query.filterField) + " ILIKE " +
                bind("%" + escapeLikePattern(query.filterValue.trim()) + "%") + " ESCAPE '!' "
        }
        val where = conditions.takeIf { it.isNotEmpty() }?.joinToString(" AND ") ?: "TRUE"
        val countSql = "SELECT count(*) AS total FROM ${tableName(definition.table)} t WHERE $where"
        val countParameters = parameters.toList()
        val sortField = query.sortField?.takeIf { it.isNotBlank() } ?: definition.defaultSortField
        val sort = sortExpression(sortField)
        val direction = if (query.sortField == null) {
            if (definition.defaultSortDirection == "asc") "ASC" else "DESC"
        } else if (query.sortDirection.equals("asc", ignoreCase = true)) "ASC" else "DESC"
        val pagination = if (pageSize == 0) {
            " LIMIT ${bind(MAX_UNPAGED_ROWS + 1)}"
        } else {
            " LIMIT ${bind(pageSize)} OFFSET ${bind((page - 1) * pageSize)}"
        }
        val recordsSql =
            "SELECT t.* FROM ${tableName(definition.table)} t WHERE $where " +
                "ORDER BY $sort $direction, t.created_at DESC, t.id DESC$pagination"
        val countValues = Tuple.tuple()
        val recordsValues = Tuple.tuple()
        countParameters.forEach(countValues::addValue)
        parameters.forEach(recordsValues::addValue)
        val snapshot: Future<Pair<Long, List<JsonObject>>> =
            pool.withTransaction<Pair<Long, List<JsonObject>>> { connection ->
                connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY").execute()
                    .compose {
                        connection.preparedQuery(countSql).execute(countValues)
                    }
                    .compose { totals ->
                        connection.preparedQuery(recordsSql).execute(recordsValues)
                            .map { rows ->
                                totals.first().getLong("total") to rows.map { row -> documentJson(row, definition) }
                            }
                    }
            }
        return snapshot.compose<JsonObject> { result ->
            val total = result.first
            val documents = result.second
            if (pageSize == 0 && documents.size > MAX_UNPAGED_ROWS) {
                Future.failedFuture<JsonObject>(
                    DocumentValidationException(
                        "一次性查询最多返回 ${MAX_UNPAGED_ROWS} 条记录，请增加筛选条件或使用分页查询",
                        "pageSize",
                        "RESULT_LIMIT_EXCEEDED",
                    ),
                )
            } else {
                loadListDocuments(definition, documents).map { items ->
                    JsonObject()
                        .put("items", items)
                        .put("page", page)
                        .put("pageSize", pageSize)
                        .put("total", total)
                }
            }
        }
    }

    private fun <T> mapUniqueConstraintFailure(
        future: Future<T>,
        definition: DocumentDefinition,
    ): Future<T> =
        future.recover { failure ->
            val postgresFailure = generateSequence(failure) { it.cause }
                .filterIsInstance<PgException>()
                .firstOrNull()
            if (postgresFailure?.sqlState != "23505") {
                Future.failedFuture<T>(failure)
            } else {
                val table = definition.table.substringAfterLast('.')
                val field = definition.fields.firstOrNull { candidate ->
                    postgresFailure.constraint == "ix_${table}_unique_${candidate.name}".take(60)
                }
                val child = definition.children.firstOrNull { candidate ->
                    val childTable = candidate.table.substringAfterLast('.')
                    postgresFailure.constraint == "ix_${childTable}_parent_line_no".take(60)
                }
                Future.failedFuture<T>(
                    DocumentValidationException(
                        "数据与现有记录冲突，请检查唯一字段",
                        field?.name ?: child?.name.orEmpty(),
                        "UNIQUE_CONFLICT",
                    ),
                )
            }
        }

    private fun loadListDocuments(
        definition: DocumentDefinition,
        documents: Iterable<JsonObject>,
    ): Future<JsonArray> =
        addLinkDisplays(definition.fields, documents.toList()).map { loaded ->
            JsonArray().also { items -> loaded.forEach(items::add) }
        }

    private fun saveChildren(
        connection: SqlConnection,
        definition: DocumentDefinition,
        parentId: UUID,
        data: JsonObject,
        preserveIds: Boolean,
    ): Future<Map<String, JsonArray>> {
        var result: Future<Map<String, JsonArray>> = Future.succeededFuture(emptyMap())
        definition.children.forEach { child ->
            if (data.containsKey(child.name)) {
                val lines = data.getJsonArray(child.name) ?: JsonArray()
                result =
                    result.compose { saved ->
                        saveChild(connection, definition, child, parentId, lines, preserveIds)
                            .map { saved + (child.name to it) }
                    }
            }
        }
        return result
    }

    private fun saveChild(
        connection: SqlConnection,
        definition: DocumentDefinition,
        child: ChildDefinition,
        parentId: UUID,
        lines: JsonArray,
        preserveIds: Boolean,
    ): Future<JsonArray> {
        val parentColumn = definition.name + "_id"
        val childTable = tableName(child.table)
        val existingIds =
            if (preserveIds) {
                val selectSql =
                    "SELECT id FROM " + childTable + " WHERE " +
                        quoteIdentifier(parentColumn) + " = $1"
                connection.preparedQuery(selectSql).execute(Tuple.of(parentId)).map { rows ->
                    rows.map { it.getUUID("id") }.toSet()
                }
            } else {
                Future.succeededFuture<Set<UUID>>(emptySet())
            }
        return existingIds.compose { ids ->
            val requestedIds = lines.mapNotNull { (it as JsonObject).getString("id")?.let(UUID::fromString) }
            if (preserveIds && requestedIds.any { it !in ids }) {
                return@compose Future.failedFuture<JsonArray>("子表行不属于当前父单据或已不存在")
            }
            if (requestedIds.size != requestedIds.toSet().size) {
                return@compose Future.failedFuture<JsonArray>("子表行 ID 不能重复")
            }

            // 只删除目标集合中不存在的旧行；已有行通过 ID 更新，不重建身份。
            var chain: Future<Void> = Future.succeededFuture()
            (ids - requestedIds.toSet()).forEach { removedId ->
                chain = chain.compose {
                    connection.preparedQuery(
                        "DELETE FROM $childTable WHERE ${quoteIdentifier(parentColumn)} = $1 AND id = $2",
                    ).execute(Tuple.of(parentId, removedId)).mapEmpty()
                }
            }

            val savedLines = JsonArray()
            lines.forEachIndexed { index, value ->
                val line = value as JsonObject
                val requestedId = line.getString("id")?.let(UUID::fromString)
                val fields = child.fields.filter { it.type != "Table" && line.containsKey(it.name) }
                chain = chain.compose {
                    if (requestedId != null && requestedId in ids) {
                        val assignments = listOf("\"line_no\" = ${placeholder(1)}") +
                            fields.mapIndexed { fieldIndex, field ->
                                "${quoteIdentifier(columnName(field))} = ${placeholder(fieldIndex + 2)}"
                            }
                        val values = Tuple.tuple().addValue(index + 1)
                        fields.forEach { field -> values.addValue(databaseValue(field, line.getValue(field.name))) }
                        values.addValue(requestedId)
                        values.addValue(parentId)
                        val sql =
                            "UPDATE $childTable SET ${assignments.joinToString(", ")} " +
                                "WHERE id = ${placeholder(fields.size + 2)} AND ${quoteIdentifier(parentColumn)} = ${placeholder(fields.size + 3)} " +
                                "RETURNING *"
                        connection.preparedQuery(sql).execute(values).map { rows ->
                            require(rows.size() == 1) { "子表行更新失败：$requestedId" }
                            savedLines.add(childJson(rows.first(), child))
                        }.mapEmpty()
                    } else {
                        val id = UUID.randomUUID()
                        val columns = listOf("id", parentColumn, "line_no") + fields.map(::columnName)
                        val values = Tuple.tuple().addValue(id).addValue(parentId).addValue(index + 1)
                        fields.forEach { field -> values.addValue(databaseValue(field, line.getValue(field.name))) }
                        val placeholders = columns.indices.joinToString(", ") { placeholder(it + 1) }
                        val sql =
                            "INSERT INTO $childTable (" +
                                columns.joinToString(", ") { quoteIdentifier(it) } +
                                ") VALUES ($placeholders) RETURNING *"
                        connection.preparedQuery(sql).execute(values).map { rows ->
                            savedLines.add(childJson(rows.first(), child))
                        }.mapEmpty()
                    }
                }
            }
            chain.map { savedLines }
        }
    }

    private fun loadChildren(
        definition: DocumentDefinition,
        parentId: UUID,
        document: JsonObject,
        context: RequestContext,
    ): Future<JsonObject> {
        var result: Future<JsonObject> = Future.succeededFuture(document)
        definition.children.forEach { child ->
            val parentColumn = definition.name + "_id"
            val sql =
                "SELECT * FROM ${tableName(child.table)} " +
                    "WHERE ${quoteIdentifier(parentColumn)} = $1 ORDER BY line_no ASC"
            result =
                result.compose { current ->
                    pool.preparedQuery(sql).execute(Tuple.of(parentId)).compose { rows ->
                        loadChildDocuments(child, rows).map { lines -> current.put(child.name, lines) }
                    }
                }
        }
        return result
    }

    private fun loadChildDocuments(
        child: ChildDefinition,
        rows: Iterable<Row>,
    ): Future<JsonArray> {
        val documents = rows.map { row -> childJson(row, child) }
        return addLinkDisplays(child.fields, documents).map { loaded ->
            JsonArray().also { items -> loaded.forEach(items::add) }
        }
    }

    private fun addLinkDisplays(
        fields: List<FieldDefinition>,
        documents: List<JsonObject>,
    ): Future<List<JsonObject>> {
        val bindings = fields.asSequence()
            .filter { it.type == "Link" }
            .mapNotNull { field ->
                val target = metadata.find(field.target.orEmpty()) ?: return@mapNotNull null
                val displayField = target.displayField ?: return@mapNotNull null
                val displayDefinition = target.field(displayField) ?: return@mapNotNull null
                LinkDisplayBinding(
                    fieldName = field.name,
                    targetTable = tableName(target.table),
                    displayColumn = columnName(displayDefinition),
                )
            }
            .toList()
        val groups = bindings.groupBy { it.targetTable to it.displayColumn }

        var result: Future<List<JsonObject>> = Future.succeededFuture(documents)
        groups.forEach { (target, targetBindings) ->
            val (targetTable, displayColumn) = target
            val linkedIds = documents.flatMap { document ->
                targetBindings.mapNotNull { binding ->
                    document.getString(binding.fieldName)?.let(UUID::fromString)
                }
            }.distinct()

            linkedIds.chunked(MAX_LINK_DISPLAY_BATCH_SIZE).forEach { batch ->
                val values = Tuple.tuple()
                batch.forEach(values::addValue)
                val placeholders = batch.indices.joinToString(", ") { index -> "\$" + (index + 1) }
                val sql =
                    "SELECT id, " + quoteIdentifier(displayColumn) + " AS display_value " +
                    "FROM " + targetTable + " WHERE id IN (" + placeholders + ")"
                result = result.compose { currentDocuments ->
                    pool.preparedQuery(sql).execute(values).map { rows ->
                        val displayValues = rows.associate { row ->
                            row.getUUID("id") to row.getValue("display_value")
                        }
                        currentDocuments.forEach { document ->
                            targetBindings.forEach { binding ->
                                document.getString(binding.fieldName)?.let { linkedId ->
                                    displayValues[UUID.fromString(linkedId)]?.let { displayValue ->
                                        document.put(binding.fieldName + "_display", displayValue)
                                    }
                                }
                            }
                        }
                        currentDocuments
                    }
                }
            }
        }
        return result
    }

    private fun documentJson(
        row: Row,
        definition: DocumentDefinition,
    ): JsonObject {
        val document =
            JsonObject()
                .put("id", row.getUUID("id").toString())
                .put("version", row.getLong("version"))
                .put("created_at", row.getOffsetDateTime("created_at")?.toString())
                .put("modified_at", row.getOffsetDateTime("modified_at")?.toString())
        definition.fields.filter { it.type != "Table" }.forEach { field ->
            document.put(field.name, jsonValue(row.getValue(columnName(field))))
        }
        return document
    }

    private fun childJson(
        row: Row,
        child: ChildDefinition,
    ): JsonObject {
        val document =
            JsonObject()
                .put("id", row.getUUID("id").toString())
                .put("line_no", row.getInteger("line_no"))
                .put("created_at", row.getOffsetDateTime("created_at")?.toString())
        child.fields.filter { it.type != "Table" }.forEach { field ->
            document.put(field.name, jsonValue(row.getValue(columnName(field))))
        }
        return document
    }

    private fun columnName(field: FieldDefinition): String =
        if (field.type == "Link" && !field.name.endsWith("_id")) "${field.name}_id" else field.name

    private fun databaseValue(
        field: FieldDefinition,
        value: Any?,
    ): Any? =
        when {
            value == null -> null
            field.type == "Link" -> UUID.fromString(value.toString())
            field.type == "Date" -> LocalDate.parse(value.toString())
            field.type in setOf("Money", "Quantity", "Decimal") -> BigDecimal(value.toString())
            else -> value
        }

    private fun jsonValue(value: Any?): Any? =
        when (value) {
            is UUID -> value.toString()
            is LocalDate -> value.toString()
            is OffsetDateTime -> value.toString()
            else -> value
        }

    private fun tableName(value: String): String = value.split(".").joinToString(".") { quoteIdentifier(it) }

    private fun quoteIdentifier(value: String): String {
        require(value.matches(Regex("[a-z][a-z0-9_]*"))) { "非法数据库标识符" }
        return "\"$value\""
    }

    private fun placeholder(position: Int): String = "\u0024" + position

    override fun getNumberRule(
        doctype: String,
        context: RequestContext,
    ): Future<DocumentNumberRule?> {
        if (context.scope != DocumentScope.TENANT) return Future.succeededFuture(null)
        val sql = """
            SELECT doctype, number_field, mode, pattern, reset_period, allow_edit_after_create
            FROM platform.document_number_rule
            WHERE doctype = $1
        """.trimIndent()
        return pool.preparedQuery(sql).execute(Tuple.of(doctype)).map { rows ->
            rows.firstOrNull()?.let { row ->
                DocumentNumberRule(
                    doctype = row.getString("doctype"),
                    numberField = row.getString("number_field"),
                    mode = row.getString("mode"),
                    pattern = row.getString("pattern"),
                    resetPeriod = row.getString("reset_period"),
                    allowEditAfterCreate = row.getBoolean("allow_edit_after_create"),
                )
            }
        }
    }

    override fun saveNumberRule(
        rule: DocumentNumberRule,
        context: RequestContext,
    ): Future<DocumentNumberRule> {
        if (context.scope != DocumentScope.TENANT) {
            return Future.failedFuture("平台 DocType 不使用企业编号规则")
        }
        val sql = """
            INSERT INTO platform.document_number_rule
                (doctype, number_field, mode, pattern, reset_period, allow_edit_after_create)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (doctype) DO UPDATE SET
                number_field = EXCLUDED.number_field,
                mode = EXCLUDED.mode,
                pattern = EXCLUDED.pattern,
                reset_period = EXCLUDED.reset_period,
                allow_edit_after_create = EXCLUDED.allow_edit_after_create,
                modified_at = now()
            RETURNING doctype, number_field, mode, pattern, reset_period, allow_edit_after_create
        """.trimIndent()
        return pool.preparedQuery(sql).execute(
            Tuple.of(
                rule.doctype,
                rule.numberField,
                rule.mode,
                rule.pattern,
                rule.resetPeriod,
                rule.allowEditAfterCreate,
            ),
        ).map { rows ->
            val row = rows.first()
            DocumentNumberRule(
                doctype = row.getString("doctype"),
                numberField = row.getString("number_field"),
                mode = row.getString("mode"),
                pattern = row.getString("pattern"),
                resetPeriod = row.getString("reset_period"),
                allowEditAfterCreate = row.getBoolean("allow_edit_after_create"),
            )
        }
    }

    override fun isNumberAvailable(
        rule: DocumentNumberRule,
        value: String,
        excludeId: UUID?,
        context: RequestContext,
    ): Future<Boolean> {
        val definition = metadata.all().firstOrNull { it.doctype == rule.doctype }
            ?: return Future.failedFuture("编号规则引用的 DocType 不存在：" + rule.doctype)
        val field = definition.field(rule.numberField)
            ?: return Future.failedFuture("编号规则引用的字段不存在：${rule.numberField}")
        val column = quoteIdentifier(columnName(field))
        val sql = if (excludeId == null) {
            "SELECT NOT EXISTS (SELECT 1 FROM ${tableName(definition.table)} WHERE $column = $1)"
        } else {
            "SELECT NOT EXISTS (SELECT 1 FROM ${tableName(definition.table)} WHERE $column = $1 AND id <> $2)"
        }
        val values = if (excludeId == null) {
            Tuple.of(value)
        } else {
            Tuple.of(value, excludeId)
        }
        return pool.preparedQuery(sql).execute(values).map { rows -> rows.first().getBoolean(0) }
    }

    override fun nextNumber(
        rule: DocumentNumberRule,
        context: RequestContext,
    ): Future<String> {
        require(context.scope == DocumentScope.TENANT) {
            "平台 DocType 不支持企业自动编号规则"
        }
        require(rule.mode == "AUTO" && !rule.pattern.isNullOrBlank()) { "编号规则未配置自动编号格式" }
        // 当前原型的租户上下文尚未提供时区；先使用 UTC，自租户时区配置接入后替换此默认值。
        val now = LocalDate.now(ZoneOffset.UTC)
        val periodKey = if (rule.resetPeriod == "YEARLY") now.year.toString() else "never"
        val sql = """
            INSERT INTO platform.document_number_counter (doctype, period_key, current_value)
            VALUES ($1, $2, 1)
            ON CONFLICT (doctype, period_key)
            DO UPDATE SET current_value = platform.document_number_counter.current_value + 1
            RETURNING current_value
        """.trimIndent()
        return pool.preparedQuery(sql).execute(Tuple.of(rule.doctype, periodKey)).map { rows ->
            val sequence = rows.first().getLong("current_value")
            val sequenceToken = Regex("""[{]SEQ:([0-9]{1,2})[}]""").find(rule.pattern!!)
                ?: throw IllegalStateException("编号格式缺少 SEQ 模板")
            val width = sequenceToken.groupValues[1].toInt()
            rule.pattern
                .replace("{YY}", (now.year % 100).toString().padStart(2, '0'))
                .replace(sequenceToken.value, sequence.toString().padStart(width, '0'))
        }
    }

}
}${it + 1}" }
            val sql = "SELECT id FROM ${tableName(definition.table)} WHERE id IN ($placeholders)"
            val parameters = Tuple.tuple()
            batch.forEach(parameters::addValue)
            result = result.compose { found ->
                pool.preparedQuery(sql).execute(parameters).map { rows ->
                    found + rows.map { row -> row.getUUID("id") }.toSet()
                }
            }
        }
        return result
    }

    override fun create(
        doctype: String,
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject> {
        val id = UUID.randomUUID()
        val now = OffsetDateTime.now()
        val fields = definition.fields.filter { it.type != "Table" && data.containsKey(it.name) }
        val columns =
            listOf(
                "id",
                "version",
                "created_by",
                "created_at",
                "modified_by",
                "modified_at",
            ) + fields.map(::columnName)
        val values =
            Tuple
                .tuple()
                .addValue(id)
                .addValue(1L)
                .addValue(context.userId)
                .addValue(now)
                .addValue(context.userId)
                .addValue(now)
        fields.forEach { field ->
            values.addValue(databaseValue(field, data.getValue(field.name)))
        }
        val placeholders = columns.indices.joinToString(", ") { placeholder(it + 1) }
        val sql =
            "INSERT INTO ${tableName(definition.table)} " +
                "(${columns.joinToString(", ") { quoteIdentifier(it) }}) " +
                "VALUES ($placeholders) RETURNING *"
        val transaction =
            pool.withTransaction<JsonObject> { connection ->
                connection.preparedQuery(sql).execute(values).compose { rows ->
                    val document = documentJson(rows.first(), definition)
                    saveChildren(connection, definition, id, data, preserveIds = false).map { children ->
                        children.forEach { (field, items) -> document.put(field, items) }
                        document
                    }
                }
            }
        return mapUniqueConstraintFailure(
            transaction.compose { created: JsonObject ->
                get(doctype, definition, id, context).map { loaded: JsonObject? -> loaded ?: created }
            },
            definition,
        )
    }

    override fun get(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<JsonObject?> {
        val sql = "SELECT * FROM ${tableName(definition.table)} WHERE id = $1"
        return pool.preparedQuery(sql).execute(Tuple.of(id)).compose { rows ->
            val row = rows.firstOrNull()
            if (row == null) {
                Future.succeededFuture<JsonObject?>(null)
            } else {
                addLinkDisplays(definition.fields, listOf(documentJson(row, definition))).compose { documents ->
                    loadChildren(definition, id, documents.first(), context).map { it as JsonObject? }
                }
            }
        }
    }

    override fun update(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject?> {
        val fields = definition.fields.filter { it.type != "Table" && data.containsKey(it.name) }
        val values = Tuple.tuple()
        fields.forEach { field ->
            values.addValue(databaseValue(field, data.getValue(field.name)))
        }
        values
            .addValue(context.userId)
            .addValue(OffsetDateTime.now())
            .addValue(id)
            .addValue(version)
        val assignments =
            fields.mapIndexed { index, field ->
                "${quoteIdentifier(columnName(field))} = ${placeholder(index + 1)}"
            } +
                listOf(
                    "modified_by = ${placeholder(fields.size + 1)}",
                    "modified_at = ${placeholder(fields.size + 2)}",
                    "version = version + 1",
                )
        val sql =
            "UPDATE ${tableName(definition.table)} SET ${assignments.joinToString(", ")} " +
                "WHERE id = ${placeholder(fields.size + 3)} " +
                "AND version = ${placeholder(fields.size + 4)} RETURNING *"
        val transaction =
            pool.withTransaction<JsonObject?> { connection ->
                connection.preparedQuery(sql).execute(values).compose { rows ->
                    val row = rows.firstOrNull()
                    if (row == null) {
                        Future.succeededFuture<JsonObject?>(null)
                    } else {
                        val document = documentJson(row, definition)
                        saveChildren(connection, definition, id, data, preserveIds = true).map { children ->
                            children.forEach { (field, items) -> document.put(field, items) }
                            document
                        }
                    }
                }
            }
        return mapUniqueConstraintFailure(
            transaction.compose { updated: JsonObject? ->
                if (updated == null) {
                    Future.succeededFuture<JsonObject?>(null)
                } else {
                    get(doctype, definition, id, context)
                }
            },
            definition,
        )
    }

    override fun delete(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        context: RequestContext,
    ): Future<Boolean> {
        val sql =
            "DELETE FROM ${tableName(definition.table)} " +
                "WHERE id = $1 AND version = $2"
        return pool.preparedQuery(sql).execute(Tuple.of(id, version))
            .map { it.rowCount() > 0 }
    }

    override fun list(
        doctype: String,
        definition: DocumentDefinition,
        page: Int,
        pageSize: Int,
        query: DocumentListQuery,
        context: RequestContext,
    ): Future<JsonObject> {
        val parameters = mutableListOf<Any?>()
        fun bind(value: Any?): String {
            parameters.add(value)
            return "$" + parameters.size
        }
        fun referenceExpression(field: FieldDefinition): String? {
            if (field.type != "Link") return null
            val target = metadata.find(field.target.orEmpty()) ?: return null
            val displayField = target.displayField ?: return null
            return "(SELECT link_target.${quoteIdentifier(columnName(target.field(displayField) ?: return null))} FROM ${tableName(target.table)} link_target " +
                "WHERE link_target.id = t.${quoteIdentifier(columnName(field))})"
        }
        fun textExpression(fieldName: String): String {
            val field = definition.field(fieldName) ?: throw IllegalArgumentException("未知列表字段：$fieldName")
            return referenceExpression(field) ?: "t.${quoteIdentifier(columnName(field))}::text"
        }
        fun sortExpression(fieldName: String): String {
            if (fieldName == "modified_at" || fieldName == "created_at") return "t.${quoteIdentifier(fieldName)}"
            val field = definition.field(fieldName) ?: throw IllegalArgumentException("未知列表字段：$fieldName")
            return referenceExpression(field) ?: "t.${quoteIdentifier(columnName(field))}"
        }

        val conditions = mutableListOf<String>()
        if (!query.search.isNullOrBlank()) {
            val fields = query.searchFields.ifEmpty { definition.searchFields.ifEmpty { definition.listFields } }
                .filter { definition.field(it) != null }
            if (fields.isNotEmpty()) {
                val parameter = bind("%" + escapeLikePattern(query.search.trim()) + "%")
                conditions += fields.joinToString(" OR ", prefix = "(", postfix = ")") { field ->
                    textExpression(field) + " ILIKE " + parameter + " ESCAPE '!'"
                }
            }
        }
        fun compileFilter(node: JsonObject): String? {
            when (node.getString("type")) {
                "group" -> {
                    val logic = if (node.getString("logic")?.equals("or", true) == true) " OR " else " AND "
                    val children = node.getJsonArray("children") ?: JsonArray()
                    val expressions = children.mapNotNull { child -> compileFilter(child as JsonObject) }
                    if (expressions.isEmpty()) return null
                    return expressions.joinToString(logic, prefix = "(", postfix = ")")
                }
                "condition" -> {
                    val fieldName = node.getString("field") ?: throw IllegalArgumentException("筛选条件缺少字段")
                    val field = definition.field(fieldName)
                        ?: throw IllegalArgumentException("未知筛选字段：$fieldName")
                    val expression = "t.${quoteIdentifier(columnName(field))}"
                    val operator = node.getString("operator") ?: throw IllegalArgumentException("筛选条件缺少操作符")
                    return when (operator) {
                        "is_set" -> "$expression IS NOT NULL"
                        "is_not_set" -> "$expression IS NULL"
                        "eq", "ne", "gt", "gte", "lt", "lte" -> {
                            val symbol = when (operator) {
                                "eq" -> "="; "ne" -> "<>"; "gt" -> ">"; "gte" -> ">="; "lt" -> "<"; else -> "<="
                            }
                            val raw = node.getValue("value")
                            val value = when (field?.type) {
                                "Date" -> LocalDate.parse(raw.toString())
                                "Link" -> UUID.fromString(raw.toString())
                                "Money", "Quantity", "Decimal" -> BigDecimal(raw.toString())
                                else -> raw.toString()
                            }
                            "$expression $symbol ${bind(value)}"
                        }
                        "contains", "starts_with", "ends_with" -> {
                            val raw = escapeLikePattern(node.getValue("value").toString())
                            val pattern = when (operator) {
                                "starts_with" -> raw + "%"
                                "ends_with" -> "%" + raw
                                else -> "%" + raw + "%"
                            }
                            "$expression ILIKE ${bind(pattern)} ESCAPE '!'"
                        }
                        "in" -> {
                            val values = node.getJsonArray("value") ?: throw IllegalArgumentException("in 操作符的值必须是数组")
                            val placeholders = values.map { value -> bind(value.toString()) }
                            "$expression IN (${placeholders.joinToString(", ")})"
                        }
                        else -> throw IllegalArgumentException("不支持的筛选操作符：$operator")
                    }
                }
                else -> throw IllegalArgumentException("未知筛选条件节点类型")
            }
        }
        query.filters?.let { filter ->
            compileFilter(filter)?.let { conditions += it }
        }
        if (!query.filterField.isNullOrBlank() && !query.filterValue.isNullOrBlank()) {
            conditions += textExpression(query.filterField) + " ILIKE " +
                bind("%" + escapeLikePattern(query.filterValue.trim()) + "%") + " ESCAPE '!' "
        }
        val where = conditions.takeIf { it.isNotEmpty() }?.joinToString(" AND ") ?: "TRUE"
        val countSql = "SELECT count(*) AS total FROM ${tableName(definition.table)} t WHERE $where"
        val countParameters = parameters.toList()
        val sortField = query.sortField?.takeIf { it.isNotBlank() } ?: definition.defaultSortField
        val sort = sortExpression(sortField)
        val direction = if (query.sortField == null) {
            if (definition.defaultSortDirection == "asc") "ASC" else "DESC"
        } else if (query.sortDirection.equals("asc", ignoreCase = true)) "ASC" else "DESC"
        val pagination = if (pageSize == 0) {
            " LIMIT ${bind(MAX_UNPAGED_ROWS + 1)}"
        } else {
            " LIMIT ${bind(pageSize)} OFFSET ${bind((page - 1) * pageSize)}"
        }
        val recordsSql =
            "SELECT t.* FROM ${tableName(definition.table)} t WHERE $where " +
                "ORDER BY $sort $direction, t.created_at DESC, t.id DESC$pagination"
        val countValues = Tuple.tuple()
        val recordsValues = Tuple.tuple()
        countParameters.forEach(countValues::addValue)
        parameters.forEach(recordsValues::addValue)
        val snapshot: Future<Pair<Long, List<JsonObject>>> =
            pool.withTransaction<Pair<Long, List<JsonObject>>> { connection ->
                connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY").execute()
                    .compose {
                        connection.preparedQuery(countSql).execute(countValues)
                    }
                    .compose { totals ->
                        connection.preparedQuery(recordsSql).execute(recordsValues)
                            .map { rows ->
                                totals.first().getLong("total") to rows.map { row -> documentJson(row, definition) }
                            }
                    }
            }
        return snapshot.compose<JsonObject> { result ->
            val total = result.first
            val documents = result.second
            if (pageSize == 0 && documents.size > MAX_UNPAGED_ROWS) {
                Future.failedFuture<JsonObject>(
                    DocumentValidationException(
                        "一次性查询最多返回 ${MAX_UNPAGED_ROWS} 条记录，请增加筛选条件或使用分页查询",
                        "pageSize",
                        "RESULT_LIMIT_EXCEEDED",
                    ),
                )
            } else {
                loadListDocuments(definition, documents).map { items ->
                    JsonObject()
                        .put("items", items)
                        .put("page", page)
                        .put("pageSize", pageSize)
                        .put("total", total)
                }
            }
        }
    }

    private fun <T> mapUniqueConstraintFailure(
        future: Future<T>,
        definition: DocumentDefinition,
    ): Future<T> =
        future.recover { failure ->
            val postgresFailure = generateSequence(failure) { it.cause }
                .filterIsInstance<PgException>()
                .firstOrNull()
            if (postgresFailure?.sqlState != "23505") {
                Future.failedFuture<T>(failure)
            } else {
                val table = definition.table.substringAfterLast('.')
                val field = definition.fields.firstOrNull { candidate ->
                    postgresFailure.constraint == "ix_${table}_unique_${candidate.name}".take(60)
                }
                val child = definition.children.firstOrNull { candidate ->
                    val childTable = candidate.table.substringAfterLast('.')
                    postgresFailure.constraint == "ix_${childTable}_parent_line_no".take(60)
                }
                Future.failedFuture<T>(
                    DocumentValidationException(
                        "数据与现有记录冲突，请检查唯一字段",
                        field?.name ?: child?.name.orEmpty(),
                        "UNIQUE_CONFLICT",
                    ),
                )
            }
        }

    private fun loadListDocuments(
        definition: DocumentDefinition,
        documents: Iterable<JsonObject>,
    ): Future<JsonArray> =
        addLinkDisplays(definition.fields, documents.toList()).map { loaded ->
            JsonArray().also { items -> loaded.forEach(items::add) }
        }

    private fun saveChildren(
        connection: SqlConnection,
        definition: DocumentDefinition,
        parentId: UUID,
        data: JsonObject,
        preserveIds: Boolean,
    ): Future<Map<String, JsonArray>> {
        var result: Future<Map<String, JsonArray>> = Future.succeededFuture(emptyMap())
        definition.children.forEach { child ->
            if (data.containsKey(child.name)) {
                val lines = data.getJsonArray(child.name) ?: JsonArray()
                result =
                    result.compose { saved ->
                        saveChild(connection, definition, child, parentId, lines, preserveIds)
                            .map { saved + (child.name to it) }
                    }
            }
        }
        return result
    }

    private fun saveChild(
        connection: SqlConnection,
        definition: DocumentDefinition,
        child: ChildDefinition,
        parentId: UUID,
        lines: JsonArray,
        preserveIds: Boolean,
    ): Future<JsonArray> {
        val parentColumn = definition.name + "_id"
        val childTable = tableName(child.table)
        val existingIds =
            if (preserveIds) {
                val selectSql =
                    "SELECT id FROM " + childTable + " WHERE " +
                        quoteIdentifier(parentColumn) + " = $1"
                connection.preparedQuery(selectSql).execute(Tuple.of(parentId)).map { rows ->
                    rows.map { it.getUUID("id") }.toSet()
                }
            } else {
                Future.succeededFuture<Set<UUID>>(emptySet())
            }
        return existingIds.compose { ids ->
            val requestedIds = lines.mapNotNull { (it as JsonObject).getString("id")?.let(UUID::fromString) }
            if (preserveIds && requestedIds.any { it !in ids }) {
                return@compose Future.failedFuture<JsonArray>("子表行不属于当前父单据或已不存在")
            }
            if (requestedIds.size != requestedIds.toSet().size) {
                return@compose Future.failedFuture<JsonArray>("子表行 ID 不能重复")
            }

            // 只删除目标集合中不存在的旧行；已有行通过 ID 更新，不重建身份。
            var chain: Future<Void> = Future.succeededFuture()
            (ids - requestedIds.toSet()).forEach { removedId ->
                chain = chain.compose {
                    connection.preparedQuery(
                        "DELETE FROM $childTable WHERE ${quoteIdentifier(parentColumn)} = $1 AND id = $2",
                    ).execute(Tuple.of(parentId, removedId)).mapEmpty()
                }
            }

            val savedLines = JsonArray()
            lines.forEachIndexed { index, value ->
                val line = value as JsonObject
                val requestedId = line.getString("id")?.let(UUID::fromString)
                val fields = child.fields.filter { it.type != "Table" && line.containsKey(it.name) }
                chain = chain.compose {
                    if (requestedId != null && requestedId in ids) {
                        val assignments = listOf("\"line_no\" = ${placeholder(1)}") +
                            fields.mapIndexed { fieldIndex, field ->
                                "${quoteIdentifier(columnName(field))} = ${placeholder(fieldIndex + 2)}"
                            }
                        val values = Tuple.tuple().addValue(index + 1)
                        fields.forEach { field -> values.addValue(databaseValue(field, line.getValue(field.name))) }
                        values.addValue(requestedId)
                        values.addValue(parentId)
                        val sql =
                            "UPDATE $childTable SET ${assignments.joinToString(", ")} " +
                                "WHERE id = ${placeholder(fields.size + 2)} AND ${quoteIdentifier(parentColumn)} = ${placeholder(fields.size + 3)} " +
                                "RETURNING *"
                        connection.preparedQuery(sql).execute(values).map { rows ->
                            require(rows.size() == 1) { "子表行更新失败：$requestedId" }
                            savedLines.add(childJson(rows.first(), child))
                        }.mapEmpty()
                    } else {
                        val id = UUID.randomUUID()
                        val columns = listOf("id", parentColumn, "line_no") + fields.map(::columnName)
                        val values = Tuple.tuple().addValue(id).addValue(parentId).addValue(index + 1)
                        fields.forEach { field -> values.addValue(databaseValue(field, line.getValue(field.name))) }
                        val placeholders = columns.indices.joinToString(", ") { placeholder(it + 1) }
                        val sql =
                            "INSERT INTO $childTable (" +
                                columns.joinToString(", ") { quoteIdentifier(it) } +
                                ") VALUES ($placeholders) RETURNING *"
                        connection.preparedQuery(sql).execute(values).map { rows ->
                            savedLines.add(childJson(rows.first(), child))
                        }.mapEmpty()
                    }
                }
            }
            chain.map { savedLines }
        }
    }

    private fun loadChildren(
        definition: DocumentDefinition,
        parentId: UUID,
        document: JsonObject,
        context: RequestContext,
    ): Future<JsonObject> {
        var result: Future<JsonObject> = Future.succeededFuture(document)
        definition.children.forEach { child ->
            val parentColumn = definition.name + "_id"
            val sql =
                "SELECT * FROM ${tableName(child.table)} " +
                    "WHERE ${quoteIdentifier(parentColumn)} = $1 ORDER BY line_no ASC"
            result =
                result.compose { current ->
                    pool.preparedQuery(sql).execute(Tuple.of(parentId)).compose { rows ->
                        loadChildDocuments(child, rows).map { lines -> current.put(child.name, lines) }
                    }
                }
        }
        return result
    }

    private fun loadChildDocuments(
        child: ChildDefinition,
        rows: Iterable<Row>,
    ): Future<JsonArray> {
        val documents = rows.map { row -> childJson(row, child) }
        return addLinkDisplays(child.fields, documents).map { loaded ->
            JsonArray().also { items -> loaded.forEach(items::add) }
        }
    }

    private fun addLinkDisplays(
        fields: List<FieldDefinition>,
        documents: List<JsonObject>,
    ): Future<List<JsonObject>> {
        val bindings = fields.asSequence()
            .filter { it.type == "Link" }
            .mapNotNull { field ->
                val target = metadata.find(field.target.orEmpty()) ?: return@mapNotNull null
                val displayField = target.displayField ?: return@mapNotNull null
                val displayDefinition = target.field(displayField) ?: return@mapNotNull null
                LinkDisplayBinding(
                    fieldName = field.name,
                    targetTable = tableName(target.table),
                    displayColumn = columnName(displayDefinition),
                )
            }
            .toList()
        val groups = bindings.groupBy { it.targetTable to it.displayColumn }

        var result: Future<List<JsonObject>> = Future.succeededFuture(documents)
        groups.forEach { (target, targetBindings) ->
            val (targetTable, displayColumn) = target
            val linkedIds = documents.flatMap { document ->
                targetBindings.mapNotNull { binding ->
                    document.getString(binding.fieldName)?.let(UUID::fromString)
                }
            }.distinct()

            linkedIds.chunked(MAX_LINK_DISPLAY_BATCH_SIZE).forEach { batch ->
                val values = Tuple.tuple()
                batch.forEach(values::addValue)
                val placeholders = batch.indices.joinToString(", ") { index -> "\$" + (index + 1) }
                val sql =
                    "SELECT id, " + quoteIdentifier(displayColumn) + " AS display_value " +
                    "FROM " + targetTable + " WHERE id IN (" + placeholders + ")"
                result = result.compose { currentDocuments ->
                    pool.preparedQuery(sql).execute(values).map { rows ->
                        val displayValues = rows.associate { row ->
                            row.getUUID("id") to row.getValue("display_value")
                        }
                        currentDocuments.forEach { document ->
                            targetBindings.forEach { binding ->
                                document.getString(binding.fieldName)?.let { linkedId ->
                                    displayValues[UUID.fromString(linkedId)]?.let { displayValue ->
                                        document.put(binding.fieldName + "_display", displayValue)
                                    }
                                }
                            }
                        }
                        currentDocuments
                    }
                }
            }
        }
        return result
    }

    private fun documentJson(
        row: Row,
        definition: DocumentDefinition,
    ): JsonObject {
        val document =
            JsonObject()
                .put("id", row.getUUID("id").toString())
                .put("version", row.getLong("version"))
                .put("created_at", row.getOffsetDateTime("created_at")?.toString())
                .put("modified_at", row.getOffsetDateTime("modified_at")?.toString())
        definition.fields.filter { it.type != "Table" }.forEach { field ->
            document.put(field.name, jsonValue(row.getValue(columnName(field))))
        }
        return document
    }

    private fun childJson(
        row: Row,
        child: ChildDefinition,
    ): JsonObject {
        val document =
            JsonObject()
                .put("id", row.getUUID("id").toString())
                .put("line_no", row.getInteger("line_no"))
                .put("created_at", row.getOffsetDateTime("created_at")?.toString())
        child.fields.filter { it.type != "Table" }.forEach { field ->
            document.put(field.name, jsonValue(row.getValue(columnName(field))))
        }
        return document
    }

    private fun columnName(field: FieldDefinition): String =
        if (field.type == "Link" && !field.name.endsWith("_id")) "${field.name}_id" else field.name

    private fun databaseValue(
        field: FieldDefinition,
        value: Any?,
    ): Any? =
        when {
            value == null -> null
            field.type == "Link" -> UUID.fromString(value.toString())
            field.type == "Date" -> LocalDate.parse(value.toString())
            field.type in setOf("Money", "Quantity", "Decimal") -> BigDecimal(value.toString())
            else -> value
        }

    private fun jsonValue(value: Any?): Any? =
        when (value) {
            is UUID -> value.toString()
            is LocalDate -> value.toString()
            is OffsetDateTime -> value.toString()
            else -> value
        }

    private fun tableName(value: String): String = value.split(".").joinToString(".") { quoteIdentifier(it) }

    private fun quoteIdentifier(value: String): String {
        require(value.matches(Regex("[a-z][a-z0-9_]*"))) { "非法数据库标识符" }
        return "\"$value\""
    }

    private fun placeholder(position: Int): String = "\u0024" + position

    override fun getNumberRule(
        doctype: String,
        context: RequestContext,
    ): Future<DocumentNumberRule?> {
        if (context.scope != DocumentScope.TENANT) return Future.succeededFuture(null)
        val sql = """
            SELECT doctype, number_field, mode, pattern, reset_period, allow_edit_after_create
            FROM platform.document_number_rule
            WHERE doctype = $1
        """.trimIndent()
        return pool.preparedQuery(sql).execute(Tuple.of(doctype)).map { rows ->
            rows.firstOrNull()?.let { row ->
                DocumentNumberRule(
                    doctype = row.getString("doctype"),
                    numberField = row.getString("number_field"),
                    mode = row.getString("mode"),
                    pattern = row.getString("pattern"),
                    resetPeriod = row.getString("reset_period"),
                    allowEditAfterCreate = row.getBoolean("allow_edit_after_create"),
                )
            }
        }
    }

    override fun saveNumberRule(
        rule: DocumentNumberRule,
        context: RequestContext,
    ): Future<DocumentNumberRule> {
        if (context.scope != DocumentScope.TENANT) {
            return Future.failedFuture("平台 DocType 不使用企业编号规则")
        }
        val sql = """
            INSERT INTO platform.document_number_rule
                (doctype, number_field, mode, pattern, reset_period, allow_edit_after_create)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (doctype) DO UPDATE SET
                number_field = EXCLUDED.number_field,
                mode = EXCLUDED.mode,
                pattern = EXCLUDED.pattern,
                reset_period = EXCLUDED.reset_period,
                allow_edit_after_create = EXCLUDED.allow_edit_after_create,
                modified_at = now()
            RETURNING doctype, number_field, mode, pattern, reset_period, allow_edit_after_create
        """.trimIndent()
        return pool.preparedQuery(sql).execute(
            Tuple.of(
                rule.doctype,
                rule.numberField,
                rule.mode,
                rule.pattern,
                rule.resetPeriod,
                rule.allowEditAfterCreate,
            ),
        ).map { rows ->
            val row = rows.first()
            DocumentNumberRule(
                doctype = row.getString("doctype"),
                numberField = row.getString("number_field"),
                mode = row.getString("mode"),
                pattern = row.getString("pattern"),
                resetPeriod = row.getString("reset_period"),
                allowEditAfterCreate = row.getBoolean("allow_edit_after_create"),
            )
        }
    }

    override fun isNumberAvailable(
        rule: DocumentNumberRule,
        value: String,
        excludeId: UUID?,
        context: RequestContext,
    ): Future<Boolean> {
        val definition = metadata.all().firstOrNull { it.doctype == rule.doctype }
            ?: return Future.failedFuture("编号规则引用的 DocType 不存在：" + rule.doctype)
        val field = definition.field(rule.numberField)
            ?: return Future.failedFuture("编号规则引用的字段不存在：${rule.numberField}")
        val column = quoteIdentifier(columnName(field))
        val sql = if (excludeId == null) {
            "SELECT NOT EXISTS (SELECT 1 FROM ${tableName(definition.table)} WHERE $column = $1)"
        } else {
            "SELECT NOT EXISTS (SELECT 1 FROM ${tableName(definition.table)} WHERE $column = $1 AND id <> $2)"
        }
        val values = if (excludeId == null) {
            Tuple.of(value)
        } else {
            Tuple.of(value, excludeId)
        }
        return pool.preparedQuery(sql).execute(values).map { rows -> rows.first().getBoolean(0) }
    }

    override fun nextNumber(
        rule: DocumentNumberRule,
        context: RequestContext,
    ): Future<String> {
        require(context.scope == DocumentScope.TENANT) {
            "平台 DocType 不支持企业自动编号规则"
        }
        require(rule.mode == "AUTO" && !rule.pattern.isNullOrBlank()) { "编号规则未配置自动编号格式" }
        // 当前原型的租户上下文尚未提供时区；先使用 UTC，自租户时区配置接入后替换此默认值。
        val now = LocalDate.now(ZoneOffset.UTC)
        val periodKey = if (rule.resetPeriod == "YEARLY") now.year.toString() else "never"
        val sql = """
            INSERT INTO platform.document_number_counter (doctype, period_key, current_value)
            VALUES ($1, $2, 1)
            ON CONFLICT (doctype, period_key)
            DO UPDATE SET current_value = platform.document_number_counter.current_value + 1
            RETURNING current_value
        """.trimIndent()
        return pool.preparedQuery(sql).execute(Tuple.of(rule.doctype, periodKey)).map { rows ->
            val sequence = rows.first().getLong("current_value")
            val sequenceToken = Regex("""[{]SEQ:([0-9]{1,2})[}]""").find(rule.pattern!!)
                ?: throw IllegalStateException("编号格式缺少 SEQ 模板")
            val width = sequenceToken.groupValues[1].toInt()
            rule.pattern
                .replace("{YY}", (now.year % 100).toString().padStart(2, '0'))
                .replace(sequenceToken.value, sequence.toString().padStart(width, '0'))
        }
    }

}
