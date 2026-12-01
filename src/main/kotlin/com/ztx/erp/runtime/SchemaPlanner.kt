package com.ztx.erp.runtime

import io.vertx.core.json.JsonObject
import java.security.MessageDigest
import java.sql.Connection
import java.sql.DriverManager

data class SchemaPlanStatement(
    val description: String,
    val sql: String,
)

private data class SchemaColumn(
    val name: String,
    val type: String,
    val required: Boolean,
    val defaultExpression: String? = null,
)

private data class SchemaTable(
    val schema: String,
    val table: String,
    val columns: List<SchemaColumn>,
    val constraints: List<String>,
    val indexes: List<String>,
)

class SchemaPlanner {
    fun plan(registry: MetadataRegistry): List<SchemaPlanStatement> =
        buildList {
            registry.all().forEach { definition ->
                tableSpecs(definition).forEach { table ->
                    add(
                        SchemaPlanStatement(
                            "创建 Schema ${table.schema}",
                            "CREATE SCHEMA IF NOT EXISTS ${quote(table.schema)}",
                        ),
                    )
                    add(
                        SchemaPlanStatement(
                            "创建表 ${table.schema}.${table.table}",
                            createTableSql(table),
                        ),
                    )
                    table.indexes.forEach { index ->
                        add(SchemaPlanStatement("创建索引 ${table.table}", index))
                    }
                }
            }
        }

    internal fun diff(
        connection: Connection,
        registry: MetadataRegistry,
    ): List<SchemaPlanStatement> =
        buildList {
            registry.all().forEach { definition ->
                tableSpecs(definition).forEach { table ->
                    val exists = tableExists(connection, table.schema, table.table)
                    if (!exists) {
                        add(SchemaPlanStatement("创建 Schema ${table.schema}", "CREATE SCHEMA IF NOT EXISTS ${quote(table.schema)}"))
                        add(SchemaPlanStatement("创建表 ${table.schema}.${table.table}", createTableSql(table)))
                    } else {
                        table.columns.forEach { column ->
                            val actual = findColumn(connection, table.schema, table.table, column.name)
                            if (actual == null) {
                                val requiresMigration = column.required && column.defaultExpression == null && hasRows(connection, table)
                                if (requiresMigration) {
                                    add(SchemaPlanStatement("需要显式迁移：新增必填列 ${table.schema}.${table.table}.${column.name}", ""))
                                } else {
                                    add(
                                        SchemaPlanStatement(
                                            "新增列 ${table.schema}.${table.table}.${column.name}",
                                            "ALTER TABLE ${qualified(table.schema, table.table)} ADD COLUMN IF NOT EXISTS ${columnSql(column)}",
                                        ),
                                    )
                                }
                            } else if ((canWidenToText(column, actual) || canWidenVarchar(column, actual))) {
                                add(
                                    SchemaPlanStatement(
                                        "安全扩容为 ${column.type}：${table.schema}.${table.table}.${column.name}",
                                        "ALTER TABLE ${qualified(table.schema, table.table)} ALTER COLUMN ${quote(column.name)} TYPE ${column.type}",
                                    ),
                                )
                            } else if (!columnCompatible(column, actual)) {
                                add(
                                    SchemaPlanStatement(
                                        "需要显式迁移：列结构不兼容 ${table.schema}.${table.table}.${column.name}",
                                        "-- 实际结构：$actual；期望类型：${column.type}，必填：${column.required}",
                                    ),
                                )
                            }
                        }
                    }
                    if (exists) {
                        constraintsExist(connection, table).forEach { constraint ->
                            add(SchemaPlanStatement("需要显式迁移：缺少约束 ${table.schema}.${table.table}.$constraint", "-- 请通过版本化迁移恢复约束"))
                        }
                    }
                    table.indexes.forEach { sql ->
                        val indexName = Regex("""CREATE INDEX IF NOT EXISTS "([^"]+)""" )
                            .find(sql)?.groupValues?.get(1)
                            ?: error("无法解析索引定义：$sql")
                        when {
                            !indexExists(connection, table.schema, indexName) ->
                                add(SchemaPlanStatement("创建索引 ${table.schema}.$indexName", sql))
                            !indexMatches(connection, table.schema, indexName, sql) ->
                                add(SchemaPlanStatement("需要显式迁移：索引定义不兼容 ${table.schema}.$indexName", "-- 请通过版本化迁移重建索引"))
                        }
                    }
                }
            }
        }

    internal fun validate(
        connection: Connection,
        registry: MetadataRegistry,
    ) {
        registry.all().forEach { definition ->
            tableSpecs(definition).forEach { table ->
                require(tableExists(connection, table.schema, table.table)) {
                    "缺少 DocType 数据表 ${table.schema}.${table.table}；请先执行受控 Schema 部署"
                }
                table.columns.forEach { column ->
                    val actual = findColumn(connection, table.schema, table.table, column.name)
                        ?: throw IllegalStateException(
                            "数据库结构漂移：缺少列 ${table.schema}.${table.table}.${column.name}",
                        )
                    require(columnCompatible(column, actual)) {
                        "数据库结构漂移：${table.schema}.${table.table}.${column.name} 类型不兼容，实际 $actual"
                    }
                }
                val missingConstraints = constraintsExist(connection, table)
                require(missingConstraints.isEmpty()) {
                    "数据库结构漂移：${table.schema}.${table.table} 缺少约束 ${missingConstraints.joinToString()}"
                }
                table.indexes.forEach { sql ->
                    val indexName = Regex("""CREATE INDEX IF NOT EXISTS "([^"]+)""" )
                        .find(sql)?.groupValues?.get(1)
                        ?: error("无法解析索引定义：$sql")
                    require(indexMatches(connection, table.schema, indexName, sql)) {
                        "数据库结构漂移：缺少索引 ${table.schema}.$indexName"
                    }
                }
            }
        }
    }

    private fun constraintsExist(connection: Connection, table: SchemaTable): List<String> =
        table.constraints.filterNot { sql ->
            val match = Regex("""(PRIMARY KEY|UNIQUE|FOREIGN KEY)\s*\(([^)]+)\)""").find(sql)
                ?: error("无法解析约束定义：$sql")
            val type = when (match.groupValues[1]) {
                "PRIMARY KEY" -> "p"
                "UNIQUE" -> "u"
                "FOREIGN KEY" -> "f"
                else -> error("不支持的约束类型：$sql")
            }
            val columns = match.groupValues[2].split(",").joinToString(",") { it.trim().removeSurrounding("\"") }
            val target =
                if (type == "f") {
                    Regex("""REFERENCES\s+"([^"]+)"\."([^"]+)"\s*\(([^)]+)\)""", RegexOption.IGNORE_CASE)
                        .find(sql)
                        ?: error("无法解析外键目标：$sql")
                } else {
                    null
                }
            val targetClause =
                if (target != null) {
                    "AND rn.nspname = ? AND rt.relname = ? AND c.confdeltype = 'c' AND c.convalidated = true " +
                        "AND (SELECT string_agg(a.attname, ',' ORDER BY keys.ordinality) " +
                        "FROM unnest(c.confkey) WITH ORDINALITY AS keys(attnum, ordinality) " +
                        "JOIN pg_attribute a ON a.attrelid = rt.oid AND a.attnum = keys.attnum) = ? "
                } else {
                    ""
                }
            connection.prepareStatement(
                "SELECT EXISTS (" +
                    "SELECT 1 FROM pg_constraint c " +
                    "JOIN pg_class t ON t.oid = c.conrelid " +
                    "JOIN pg_namespace n ON n.oid = t.relnamespace " +
                    "LEFT JOIN pg_class rt ON rt.oid = c.confrelid " +
                    "LEFT JOIN pg_namespace rn ON rn.oid = rt.relnamespace " +
                    "WHERE n.nspname = ? AND t.relname = ? AND c.contype = ? " +
                    "AND (SELECT string_agg(a.attname, ',' ORDER BY keys.ordinality) " +
                    "FROM unnest(c.conkey) WITH ORDINALITY AS keys(attnum, ordinality) " +
                    "JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = keys.attnum) = ? " +
                    targetClause +
                    ")",
            ).use { statement ->
                statement.setString(1, table.schema)
                statement.setString(2, table.table)
                statement.setString(3, type)
                statement.setString(4, columns)
                if (target != null) {
                    statement.setString(5, target.groupValues[1])
                    statement.setString(6, target.groupValues[2])
                    statement.setString(
                        7,
                        target.groupValues[3].split(",").joinToString(",") { it.trim().removeSurrounding("\"") },
                    )
                }
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }.map { sql -> sql.substringAfter("CONSTRAINT ").substringBefore(" ") }

    private fun indexExists(connection: Connection, schema: String, index: String): Boolean =
        connection.prepareStatement(
            "SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = ? AND indexname = ?)",
        ).use { statement ->
            statement.setString(1, schema)
            statement.setString(2, index)
            statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
        }

    private fun indexMatches(connection: Connection, schema: String, index: String, expectedSql: String): Boolean {
        val actualDefinition = connection.prepareStatement(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = ? AND indexname = ?",
        ).use { statement ->
            statement.setString(1, schema)
            statement.setString(2, index)
            statement.executeQuery().use { rows -> if (rows.next()) rows.getString(1) else null }
        } ?: return false
        val expectedColumns = Regex("""\((.*)\)\s*$""").find(expectedSql)?.groupValues?.get(1) ?: return false
        val actualColumns = Regex("""USING\s+btree\s+\((.*)\)\s*$""", RegexOption.IGNORE_CASE)
            .find(actualDefinition)?.groupValues?.get(1) ?: return false
        fun normalize(value: String) = value.replace("\"", "").replace(Regex("\\s+"), "").lowercase()
        return normalize(expectedColumns) == normalize(actualColumns)
    }


    internal fun synchronize(
        connection: Connection,
        registry: MetadataRegistry,
    ) {
        registry.all().forEach { definition ->
            tableSpecs(definition).forEach { table ->
                connection.createStatement().use { statement ->
                    statement.execute("CREATE SCHEMA IF NOT EXISTS ${quote(table.schema)}")
                }
                val existed = tableExists(connection, table.schema, table.table)
                connection.createStatement().use { statement ->
                    statement.execute(createTableSql(table))
                }
                ensureColumns(connection, table, existed)
                val missingConstraints = constraintsExist(connection, table)
                require(missingConstraints.isEmpty()) {
                    "数据库结构漂移：${table.schema}.${table.table} 缺少约束 ${missingConstraints.joinToString()}；需要显式迁移"
                }
                table.indexes.forEach { sql ->
                    connection.createStatement().use { statement -> statement.execute(sql) }
                    val indexName = Regex("""CREATE INDEX IF NOT EXISTS "([^"]+)""" )
                        .find(sql)?.groupValues?.get(1)
                        ?: error("无法解析索引定义：$sql")
                    require(indexMatches(connection, table.schema, indexName, sql)) {
                        "索引结构不兼容：${table.schema}.$indexName；需要显式迁移"
                    }
                }
            }
        }
    }

    private fun tableSpecs(definition: DocumentDefinition): List<SchemaTable> {
        val mainParts = splitTable(definition.table)
        val mainColumns = commonDocumentColumns().toMutableList()
        definition.fields.filter { it.type != "Table" }.forEach { field ->
            val column = columnName(field)
            require(column !in reservedColumns) {
                "字段 ${field.name} 与系统列冲突"
            }
            mainColumns.add(SchemaColumn(column, sqlType(field.type), field.required))
        }
        val main =
            SchemaTable(
                schema = mainParts.first,
                table = mainParts.second,
                columns = mainColumns,
                constraints =
                    listOf(
                        "CONSTRAINT ${quote(indexName(mainParts.second, "pk"))} PRIMARY KEY (\"id\")",
                        "CONSTRAINT ${quote(indexName(mainParts.second, "tenant_name"))} UNIQUE (\"tenant_id\", \"name\")",
                    ),
                indexes =
                    listOf(
                        "CREATE INDEX IF NOT EXISTS ${quote(indexName(mainParts.second, "tenant_created"))} " +
                            "ON ${qualified(mainParts.first, mainParts.second)} " +
                            "(\"tenant_id\", \"created_at\" DESC, \"id\" DESC)",
                    ),
            )
        val children =
            definition.children.map { child ->
                val parts = splitTable(child.table)
                val parentColumn = definition.name + "_id"
                val columns =
                    mutableListOf(
                        SchemaColumn("id", "UUID", true),
                        SchemaColumn("tenant_id", "UUID", true, tenantDefault),
                        SchemaColumn(parentColumn, "UUID", true),
                        SchemaColumn("line_no", "INTEGER", true),
                        SchemaColumn("created_at", "TIMESTAMPTZ", true, "now()"),
                    )
                child.fields.filter { it.type != "Table" }.forEach { field ->
                    val column = columnName(field)
                    require(column !in reservedColumns && column != parentColumn) {
                        "子表字段 ${field.name} 与系统列冲突"
                    }
                    columns.add(SchemaColumn(column, sqlType(field.type), field.required))
                }
                SchemaTable(
                    schema = parts.first,
                    table = parts.second,
                    columns = columns,
                    constraints =
                        listOf(
                            "CONSTRAINT ${quote(indexName(parts.second, "pk"))} PRIMARY KEY (\"id\")",
                            "CONSTRAINT ${quote(indexName(parts.second, "parent_fk"))} FOREIGN KEY (${quote(parentColumn)}) " +
                                "REFERENCES ${qualified(mainParts.first, mainParts.second)} (\"id\") ON DELETE CASCADE",
                            "CONSTRAINT ${quote(indexName(parts.second, "parent_line"))} " +
                                "UNIQUE (${quote(parentColumn)}, \"line_no\")",
                        ),
                    indexes =
                        listOf(
                            "CREATE INDEX IF NOT EXISTS ${quote(indexName(parts.second, "tenant_parent_line"))} " +
                                "ON ${qualified(parts.first, parts.second)} " +
                                "(\"tenant_id\", ${quote(parentColumn)}, \"line_no\")",
                        ),
                )
            }
        return listOf(main) + children
    }

    private fun commonDocumentColumns(): List<SchemaColumn> =
        listOf(
            SchemaColumn("id", "UUID", true),
            SchemaColumn("tenant_id", "UUID", true, tenantDefault),
            SchemaColumn("name", "VARCHAR(64)", true),
            SchemaColumn("version", "BIGINT", true, "1"),
            SchemaColumn("created_by", "UUID", true, tenantDefault),
            SchemaColumn("created_at", "TIMESTAMPTZ", true, "now()"),
            SchemaColumn("modified_by", "UUID", true, tenantDefault),
            SchemaColumn("modified_at", "TIMESTAMPTZ", true, "now()"),
        )

    private fun createTableSql(table: SchemaTable): String {
        val definitions = table.columns.map { columnSql(it) } + table.constraints
        return "CREATE TABLE IF NOT EXISTS ${qualified(table.schema, table.table)} " +
            "(${definitions.joinToString(", ")})"
    }

    private fun columnSql(column: SchemaColumn): String =
        "${quote(column.name)} ${column.type}" +
            (if (column.required) " NOT NULL" else "") +
            (column.defaultExpression?.let { " DEFAULT $it" } ?: "")

    private fun ensureColumns(
        connection: Connection,
        table: SchemaTable,
        existed: Boolean,
    ) {
        table.columns.forEach { column ->
            val actual = findColumn(connection, table.schema, table.table, column.name)
            if (actual == null) {
                if (existed && column.required && column.defaultExpression == null && hasRows(connection, table)) {
                    throw IllegalStateException(
                        "表 ${table.schema}.${table.table} 新增必填列 ${column.name} 需要显式数据迁移",
                    )
                }
                connection.createStatement().use { statement ->
                    statement.execute(
                        "ALTER TABLE ${qualified(table.schema, table.table)} " +
                            "ADD COLUMN IF NOT EXISTS ${columnSql(column)}",
                    )
                }
            } else if ((canWidenToText(column, actual) || canWidenVarchar(column, actual))) {
                connection.createStatement().use { statement ->
                    statement.execute(
                        "ALTER TABLE ${qualified(table.schema, table.table)} " +
                            "ALTER COLUMN ${quote(column.name)} TYPE ${column.type}",
                    )
                }
                val widened = findColumn(connection, table.schema, table.table, column.name)
                    ?: error("列扩容后未找到：${table.schema}.${table.table}.${column.name}")
                require(columnCompatible(column, widened)) {
                    "数据库结构漂移：${table.schema}.${table.table}.${column.name} 扩容后仍不兼容，实际 $widened"
                }
            } else if (!columnCompatible(column, actual)) {
                throw IllegalStateException(
                    "数据库结构漂移：${table.schema}.${table.table}.${column.name} " +
                        "期望 ${column.type}，实际 $actual；需要显式迁移",
                )
            }
        }
    }

    private fun tableExists(
        connection: Connection,
        schema: String,
        table: String,
    ): Boolean =
        connection
            .prepareStatement(
                "SELECT EXISTS (SELECT 1 FROM information_schema.tables " +
                    "WHERE table_schema = ? AND table_name = ?)",
            ).use { statement ->
                statement.setString(1, schema)
                statement.setString(2, table)
                statement.executeQuery().use { rows ->
                    rows.next() && rows.getBoolean(1)
                }
            }

    private fun hasRows(
        connection: Connection,
        table: SchemaTable,
    ): Boolean =
        connection
            .createStatement()
            .use { statement ->
                statement
                    .executeQuery(
                        "SELECT EXISTS (SELECT 1 FROM ${qualified(table.schema, table.table)} LIMIT 1)",
                    ).use { rows ->
                        rows.next() && rows.getBoolean(1)
                    }
            }

    private fun findColumn(
        connection: Connection,
        schema: String,
        table: String,
        column: String,
    ): String? =
        connection
            .prepareStatement(
                "SELECT data_type, udt_name, numeric_precision, numeric_scale, " +
                    "character_maximum_length, is_nullable, column_default " +
                    "FROM information_schema.columns " +
                    "WHERE table_schema = ? AND table_name = ? AND column_name = ?",
            ).use { statement ->
                statement.setString(1, schema)
                statement.setString(2, table)
                statement.setString(3, column)
                statement.executeQuery().use { rows ->
                    if (!rows.next()) {
                        null
                    } else {
                        listOf(
                            rows.getString("data_type"),
                            rows.getString("udt_name"),
                            rows.getInt("numeric_precision").toString(),
                            rows.getInt("numeric_scale").toString(),
                            rows.getString("character_maximum_length") ?: "",
                            rows.getString("is_nullable"),
                            rows.getString("column_default") ?: "",
                        ).joinToString("|")
                    }
                }
            }

    private fun canWidenToText(column: SchemaColumn, actual: String): Boolean =
        column.type == "TEXT" && actual.substringBefore("|") == "character varying"

    /**
     * VARCHAR 容量增加不会丢失已有数据，可以在受控同步中自动执行；
     * 容量缩小不属于安全扩容，必须走显式版本迁移。
     */
    private fun canWidenVarchar(column: SchemaColumn, actual: String): Boolean {
        if (!column.type.startsWith("VARCHAR(")) return false
        val parts = actual.split("|")
        if (parts.getOrNull(0) != "character varying") return false
        val requestedLength = column.type.removePrefix("VARCHAR(").removeSuffix(")").toInt()
        val actualLength = parts.getOrNull(4)?.toIntOrNull() ?: return false
        return actualLength in 1 until requestedLength
    }

    private fun columnCompatible(column: SchemaColumn, actual: String): Boolean {
        val parts = actual.split("|")
        val nullable = parts.getOrNull(5) == "YES"
        val hasDatabaseDefault = !parts.getOrNull(6).isNullOrBlank()
        val nullabilityCompatible =
            if (column.required) {
                !nullable
            } else {
                nullable || hasDatabaseDefault
            }
        return compatible(column.type, actual) && nullabilityCompatible
    }

    private fun compatible(expected: String, actual: String): Boolean {
        val parts = actual.split("|")
        val dataType = parts[0]
        val udtName = parts[1]
        val precision = parts.getOrNull(2)?.toIntOrNull() ?: 0
        val scale = parts.getOrNull(3)?.toIntOrNull() ?: 0
        val characterLength = parts.getOrNull(4)?.toIntOrNull()
        return when {
            expected == "TEXT" -> dataType == "text"
            expected.startsWith("VARCHAR(") -> {
                val requestedLength = expected.removePrefix("VARCHAR(").removeSuffix(")").toInt()
                dataType == "text" || (dataType == "character varying" && (characterLength ?: 0) >= requestedLength)
            }
            expected == "UUID" -> udtName == "uuid"
            expected == "DATE" -> dataType == "date"
            expected == "BIGINT" -> udtName == "int8"
            expected == "INTEGER" -> udtName == "int4"
            expected == "TIMESTAMPTZ" -> dataType == "timestamp with time zone"
            expected.startsWith("NUMERIC(") -> {
                val requested = expected.removePrefix("NUMERIC(").removeSuffix(")").split(",")
                val requestedPrecision = requested[0].trim().toInt()
                val requestedScale = requested[1].trim().toInt()
                scale >= requestedScale && precision - scale >= requestedPrecision - requestedScale
            }
            else -> false
        }
    }
    private fun columnName(field: FieldDefinition): String =
        if (field.type == "Link" && !field.name.endsWith("_id")) {
            "${field.name}_id"
        } else {
            field.name
        }

    private fun sqlType(type: String): String =
        when (type) {
            "Text", "Select" -> "TEXT"
            "Link" -> "UUID"
            "Date" -> "DATE"
            "Money", "Quantity" -> "NUMERIC(20,6)"
            "Decimal" -> "NUMERIC(12,6)"
            else -> throw IllegalArgumentException("字段类型不能映射为数据库列：$type")
        }

    private fun splitTable(value: String): Pair<String, String> {
        require(value.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
            "非法数据库表映射：$value"
        }
        val parts = value.split(".")
        return parts[0] to parts[1]
    }

    private fun qualified(
        schema: String,
        table: String,
    ): String = "${quote(schema)}.${quote(table)}"

    private fun quote(value: String): String {
        require(value.matches(Regex("[a-z][a-z0-9_]*"))) {
            "非法数据库标识符：$value"
        }
        return "\"$value\""
    }

    private fun indexName(
        table: String,
        suffix: String,
    ): String = "ix_${table}_$suffix".take(60)

    private val reservedColumns =
        setOf(
            "id",
            "tenant_id",
            "name",
            "version",
            "created_by",
            "created_at",
            "modified_by",
            "modified_at",
            "line_no",
        )
    private val tenantDefault = "'00000000-0000-0000-0000-000000000001'"
}

class SchemaSynchronizer(
    private val jdbcUrl: String,
    private val username: String,
    private val password: String,
    private val planner: SchemaPlanner = SchemaPlanner(),
    private val evolutionValidator: MetadataSchemaEvolutionValidator = MetadataSchemaEvolutionValidator(),
) {
    fun diff(registry: MetadataRegistry): List<SchemaPlanStatement> =
        DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
            connection.isReadOnly = true
            val physicalChanges = planner.diff(connection, registry)
            val schemaStateExists =
                connection.prepareStatement(
                    "SELECT EXISTS (SELECT 1 FROM information_schema.tables " +
                        "WHERE table_schema = 'platform' AND table_name = 'ztx_schema_state')",
                ).use { statement ->
                    statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
                }
            val metadataChanges =
                if (!schemaStateExists) {
                    listOf(
                        SchemaPlanStatement(
                            "Schema State 尚未初始化",
                            "-- 首次部署时由 Flyway 创建 platform.ztx_schema_state；随后 apply 会记录 Metadata 快照",
                        ),
                    )
                } else {
                    registry.all().mapNotNull { definition ->
                        val currentMetadata = registry.raw(definition.doctype)
                        val currentHash = metadataFingerprint(currentMetadata)
                        val previous = loadSchemaState(connection, definition.doctype)
                        val previousSnapshot = loadPreviousSnapshot(connection, definition.doctype)
                        val migrationRequired =
                            if (previousSnapshot != null && previousSnapshot.fieldNames().isNotEmpty()) {
                                runCatching {
                                    evolutionValidator.validate(previousSnapshot, currentMetadata)
                                }.exceptionOrNull() as? SchemaMigrationRequiredException
                            } else {
                                null
                            }
                        when {
                            migrationRequired != null ->
                                SchemaPlanStatement(
                                    "需要显式迁移：${definition.doctype}",
                                    "-- ${migrationRequired.message}",
                                )
                            previous == null ->
                                SchemaPlanStatement("新增 Schema State：${definition.doctype}", "-- 首次部署时记录 Metadata 版本、指纹和快照")
                            previous.first != currentHash ->
                                SchemaPlanStatement("更新 Metadata Schema State：${definition.doctype}", "-- 当前 Metadata 指纹与上次部署不同")
                            else -> null
                        }
                    }
                }
            physicalChanges + metadataChanges
        }

    fun validate(registry: MetadataRegistry) {
        DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
            connection.autoCommit = false
            try {
                connection.createStatement().use { statement ->
                    statement.execute("SELECT pg_advisory_xact_lock(74192351)")
                }
                registry.all().forEach { definition ->
                    val state = loadSchemaState(connection, definition.doctype)
                        ?: throw IllegalStateException(
                            "DocType ${definition.doctype} 尚无 Schema State；请先执行受控 Schema 部署",
                        )
                    val currentHash = metadataFingerprint(registry.raw(definition.doctype))
                    require(state.first == currentHash) {
                        "DocType ${definition.doctype} 的 Metadata 已变化；生产环境不会自动修改结构，请先执行 Schema 部署"
                    }
                }
                planner.validate(connection, registry)
                connection.commit()
            } catch (failure: Exception) {
                connection.rollback()
                throw IllegalStateException("DocType 数据库结构校验失败：${failure.message}", failure)
            }
        }
    }

    fun synchronize(registry: MetadataRegistry) {
        DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
            connection.autoCommit = false
            try {
                connection.createStatement().use { statement ->
                    statement.execute("SELECT pg_advisory_xact_lock(74192351)")
                }
                registry.all().forEach { definition ->
                    val previous = loadPreviousSnapshot(connection, definition.doctype)
                    if (previous != null && previous.fieldNames().isNotEmpty()) {
                        evolutionValidator.validate(previous, registry.raw(definition.doctype))
                    }
                }
                planner.synchronize(connection, registry)
                registry.all().forEach { definition ->
                    val rawMetadata = registry.raw(definition.doctype)
                    val metadataJson = rawMetadata.encode()
                    val fingerprint = metadataFingerprint(rawMetadata)
                    val upsertSql =
                        "INSERT INTO platform.ztx_schema_state " +
                            "(doctype, metadata_version, metadata_hash, metadata_snapshot, synchronized_at) " +
                            "VALUES (?, ?, ?, ?::jsonb, now()) ON CONFLICT (doctype) DO UPDATE SET " +
                            "metadata_version = EXCLUDED.metadata_version, " +
                            "metadata_hash = EXCLUDED.metadata_hash, " +
                            "metadata_snapshot = EXCLUDED.metadata_snapshot, synchronized_at = now()"
                    connection.prepareStatement(upsertSql).use { statement ->
                        statement.setString(1, definition.doctype)
                        statement.setInt(2, definition.version)
                        statement.setString(3, fingerprint)
                        statement.setString(4, metadataJson)
                        statement.executeUpdate()
                    }
                }
                connection.commit()
            } catch (failure: Exception) {
                connection.rollback()
                throw IllegalStateException(
                    "DocType 数据库结构同步失败：${failure.message}",
                    failure,
                )
            }
        }
    }

    private fun metadataFingerprint(metadata: JsonObject): String =
        MessageDigest.getInstance("SHA-256")
            .digest(metadata.encode().toByteArray())
            .joinToString("") { "%02x".format(it) }

    private fun loadSchemaState(connection: Connection, doctype: String): Pair<String, JsonObject>? =
        connection.prepareStatement(
            "SELECT metadata_hash, metadata_snapshot::text FROM platform.ztx_schema_state WHERE doctype = ?",
        ).use { statement ->
            statement.setString(1, doctype)
            statement.executeQuery().use { rows ->
                if (rows.next()) rows.getString(1) to JsonObject(rows.getString(2)) else null
            }
        }

    private fun loadPreviousSnapshot(
        connection: Connection,
        doctype: String,
    ): JsonObject? =
        connection
            .prepareStatement(
                "SELECT metadata_snapshot::text FROM platform.ztx_schema_state WHERE doctype = ?",
            ).use { statement ->
                statement.setString(1, doctype)
                statement.executeQuery().use { rows ->
                    if (!rows.next()) {
                        null
                    } else {
                        val snapshot = rows.getString(1)
                        if (snapshot.isNullOrBlank()) null else JsonObject(snapshot)
                    }
                }
            }
}
