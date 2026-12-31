package com.ztx.erp

import com.ztx.erp.runtime.DocumentDefinition
import com.ztx.erp.runtime.DocumentListQuery
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.PgDocumentStore
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.pgclient.PgBuilder
import io.vertx.pgclient.PgConnectOptions
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.PoolOptions
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
import java.lang.reflect.Proxy
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.CompletionException
import java.util.concurrent.TimeUnit

@Testcontainers
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PgDocumentStoreTest {
    companion object {
        @Container
        @JvmField
        val postgres = PostgreSQLContainer("postgres:18.6")
            .withDatabaseName("ztx")
            .withUsername("ztx")
            .withPassword("ztx_local_dev_only")
    }
    private lateinit var vertx: Vertx
    private lateinit var pool: Pool
    private lateinit var store: PgDocumentStore
    private lateinit var definition: DocumentDefinition
    private lateinit var registry: MetadataRegistry
    private lateinit var context: RequestContext
    private var schema: String? = null

    @BeforeAll
    fun connectToPostgres() {
        vertx = Vertx.vertx()
        val connectOptions = PgConnectOptions()
            .setHost(postgres.host)
            .setPort(postgres.getMappedPort(5432))
            .setDatabase(postgres.databaseName)
            .setUser(postgres.username)
            .setPassword(postgres.password)
        pool = PgBuilder.pool()
            .with(PoolOptions().setMaxSize(4))
            .connectingTo(connectOptions)
            .using(vertx)
            .build()
    }

    @AfterAll
    fun closePostgresConnection() {
        if (this::pool.isInitialized) await(pool.close())
        if (this::vertx.isInitialized) await(vertx.close())
    }

    @BeforeEach
    fun createIsolatedTables() {
        val currentSchema = "ztx_store_it_${UUID.randomUUID().toString().replace("-", "")}"
        schema = currentSchema
        execute("""CREATE SCHEMA "$currentSchema"""")
        execute(
            """
            CREATE TABLE "$currentSchema".document (
                id UUID PRIMARY KEY,
                version BIGINT NOT NULL,
                created_by UUID NOT NULL,
                created_at TIMESTAMPTZ NOT NULL,
                modified_by UUID NOT NULL,
                modified_at TIMESTAMPTZ NOT NULL,
                subject TEXT,
                protected_value TEXT,
                CONSTRAINT ix_document_unique_subject UNIQUE (subject)
            )
            """.trimIndent(),
        )
        execute(
            """
            CREATE TABLE "$currentSchema".document_line (
                id UUID PRIMARY KEY,
                pg_store_test_document_id UUID NOT NULL
                    REFERENCES "$currentSchema".document(id) ON DELETE CASCADE,
                line_no INTEGER NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                description TEXT,
                protected_line_value TEXT
            )
            """.trimIndent(),
        )

        registry = MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "PG Store Test Document")
                    .put("table", "$currentSchema.document")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text").put("unique", true))
                            .add(
                                JsonObject()
                                    .put("name", "protected_value")
                                    .put("type", "Text")
                                    .put("readOnly", true),
                            )
                            .add(
                                JsonObject()
                                    .put("name", "lines")
                                    .put("type", "Table")
                                    .put("target", "pg_store_test_line"),
                            ),
                    ),
                JsonObject()
                    .put("doctype", "PG Store Test Line")
                    .put("table", "$currentSchema.document_line")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "description").put("type", "Text"))
                            .add(
                                JsonObject()
                                    .put("name", "protected_line_value")
                                    .put("type", "Text")
                                    .put("readOnly", true),
                            ),
                    ),
            ),
        )
        definition = registry.get("PG Store Test Document")
        store = PgDocumentStore(pool, registry)
        context = RequestContext(UUID.randomUUID(), UUID.randomUUID(), "pg-document-store-test")
    }

    @AfterEach
    fun dropIsolatedTables() {
        schema?.let { execute("""DROP SCHEMA IF EXISTS "$it" CASCADE""") }
        schema = null
    }

    // 场景：批量检查关联记录存在性并忽略不存在的 ID
    @Test
    fun `批量查询应只返回实际存在的文档 ID`() {
        // Given：数据库中已创建两条文档，并准备超过单批上限的 ID 集合。
        val first = createDocument("批量引用 A", JsonArray())
        val second = createDocument("批量引用 B", JsonArray())
        val firstId = UUID.fromString(first.getString("id"))
        val secondId = UUID.fromString(second.getString("id"))
        val ids = buildSet {
            add(firstId)
            add(secondId)
            repeat(1_001) { add(UUID.randomUUID()) }
        }
        val lookupQueryCount = AtomicInteger()
        val countingPool = Proxy.newProxyInstance(
            Pool::class.java.classLoader,
            arrayOf(Pool::class.java),
        ) { _, method, arguments ->
            val sql = arguments?.firstOrNull() as? String
            if (method.name == "preparedQuery" && sql?.contains("WHERE id IN (") == true) {
                lookupQueryCount.incrementAndGet()
            }
            method.invoke(pool, *(arguments ?: emptyArray()))
        } as Pool
        val countingStore = PgDocumentStore(countingPool, registry)

        // When：查询超过单批上限的 ID 集合，并额外执行空集合查询。
        val found = await(countingStore.existingIds(definition.doctype, definition, ids, context))
        val empty = await(countingStore.existingIds(definition.doctype, definition, emptySet(), context))

        // Then：跨两个 SQL 批次只返回实际存在的 ID，空集合不访问数据库。
        assertEquals(setOf(firstId, secondId), found)
        assertTrue(empty.isEmpty())
        assertEquals(2, lookupQueryCount.get())
    }

    // 场景：更新完整子表集合时保留已有行身份与创建时间
    @Test
    fun `更新子表集合应保留已有行 ID 和 created_at`() {
        // Given：数据库中已有两条明细，每条都有独立 ID 和创建时间。
        val created = createDocument(
            "原主题",
            JsonArray()
                .add(line("待删除", "只读值 A"))
                .add(line("待保留", "只读值 B")),
        )
        val originalLines = created.getJsonArray("lines")
        val removedId = originalLines.getJsonObject(0).getString("id")
        val retained = originalLines.getJsonObject(1)
        val retainedId = retained.getString("id")
        val retainedCreatedAt = retained.getString("created_at")

        // When：提交完整目标集合，保留一行、删除一行并新增一行。
        val updated = updateDocument(
            created.getString("id"),
            1,
            "更新后主题",
            JsonArray()
                .add(
                    JsonObject()
                        .put("id", retainedId)
                        .put("description", "保留行已更新")
                        .put("protected_line_value", "只读值 B")
                        .put("created_at", "2000-01-01T00:00:00Z"),
                )
                .add(line("新增明细", "只读值 C")),
        )

        // Then：已有行保留 ID 和 created_at；删除行消失；新行获得新 ID 与数据库创建时间。
        assertEquals(2L, updated?.getLong("version"))
        assertEquals("更新后主题", updated?.getString("subject"))
        val updatedLines = updated!!.getJsonArray("lines")
        val retainedAfterUpdate = updatedLines.getJsonObject(0)
        val inserted = updatedLines.getJsonObject(1)
        assertEquals(retainedId, retainedAfterUpdate.getString("id"))
        assertEquals(retainedCreatedAt, retainedAfterUpdate.getString("created_at"))
        assertEquals("保留行已更新", retainedAfterUpdate.getString("description"))
        assertEquals("只读值 B", retainedAfterUpdate.getString("protected_line_value"))
        assertEquals(1, retainedAfterUpdate.getInteger("line_no"))
        assertNotEquals(removedId, inserted.getString("id"))
        assertNotEquals(retainedId, inserted.getString("id"))
        assertEquals(2, inserted.getInteger("line_no"))
        assertTrue(!inserted.getString("created_at").isNullOrBlank())
    }

    // 场景：任一子表写入失败时主表和全部子表修改必须整体回滚
    @Test
    fun `子表写入失败应回滚主表和全部明细修改`() {
        // Given：已有单据及明细，并在 PostgreSQL 增加仅用于本测试的写入约束。
        val created = createDocument("原主题", JsonArray().add(line("原明细", "原只读值")))
        val currentLine = created.getJsonArray("lines").getJsonObject(0)
        execute(
            """
            ALTER TABLE "$schema".document_line
            ADD CONSTRAINT reject_test_description CHECK (description <> 'PG_STORE_TEST_FAIL')
            """.trimIndent(),
        )

        // When：主表字段可更新，但子表更新违反数据库约束。
        assertThrows(CompletionException::class.java) {
            updateDocument(
                created.getString("id"),
                1,
                "不应保存的主题",
                JsonArray().add(
                    JsonObject()
                        .put("id", currentLine.getString("id"))
                        .put("description", "PG_STORE_TEST_FAIL")
                        .put("protected_line_value", "原只读值"),
                ),
            )
        }

        // Then：事务回滚后主表版本、主表字段和子表内容均保持原值。
        val reloaded = getDocument(created.getString("id"))!!
        assertEquals(1L, reloaded.getLong("version"))
        assertEquals("原主题", reloaded.getString("subject"))
        val reloadedLine = reloaded.getJsonArray("lines").getJsonObject(0)
        assertEquals(currentLine.getString("id"), reloadedLine.getString("id"))
        assertEquals(currentLine.getString("created_at"), reloadedLine.getString("created_at"))
        assertEquals("原明细", reloadedLine.getString("description"))
        assertEquals("原只读值", reloadedLine.getString("protected_line_value"))
    }

    // 场景：其他父单据的子表行 ID 不得被当前单据接管
    @Test
    fun `更新应拒绝其他父单据的子表行 ID 并回滚主表`() {
        // Given：两个父单据分别拥有自己的明细行。
        val first = createDocument("单据 A", JsonArray().add(line("明细 A", "只读值 A")))
        val second = createDocument("单据 B", JsonArray().add(line("明细 B", "只读值 B")))
        val foreignLine = second.getJsonArray("lines").getJsonObject(0)

        // When：单据 A 的更新请求携带单据 B 的明细行 ID。
        assertThrows(CompletionException::class.java) {
            updateDocument(
                first.getString("id"),
                1,
                "不应保存的单据 A",
                JsonArray().add(
                    JsonObject()
                        .put("id", foreignLine.getString("id"))
                        .put("description", "越权修改")
                        .put("protected_line_value", "只读值 B"),
                ),
            )
        }

        // Then：单据 A 的主表和子表回滚，单据 B 的明细也保持不变。
        val reloadedFirst = getDocument(first.getString("id"))!!
        val reloadedSecond = getDocument(second.getString("id"))!!
        assertEquals("单据 A", reloadedFirst.getString("subject"))
        assertEquals(1L, reloadedFirst.getLong("version"))
        assertEquals(
            first.getJsonArray("lines").getJsonObject(0).getString("id"),
            reloadedFirst.getJsonArray("lines").getJsonObject(0).getString("id"),
        )
        assertEquals("明细 B", reloadedSecond.getJsonArray("lines").getJsonObject(0).getString("description"))
        assertEquals("只读值 B", reloadedSecond.getJsonArray("lines").getJsonObject(0).getString("protected_line_value"))
    }

    // 场景：乐观锁版本冲突时不得修改任何子表行
    @Test
    fun `版本冲突应阻止主表和子表集合写入`() {
        // Given：单据当前版本为 1，并拥有一条明细。
        val created = createDocument("原主题", JsonArray().add(line("原明细", "原只读值")))

        // When：使用不匹配的版本提交会删除明细的目标集合。
        val updated = updateDocument(
            created.getString("id"),
            2,
            "冲突主题",
            JsonArray(),
        )

        // Then：Store 返回版本冲突信号，数据库中的主表及明细保持不变。
        assertNull(updated)
        val reloaded = getDocument(created.getString("id"))!!
        assertEquals(1L, reloaded.getLong("version"))
        assertEquals("原主题", reloaded.getString("subject"))
        assertEquals(1, reloaded.getJsonArray("lines").size())
        assertEquals("原明细", reloaded.getJsonArray("lines").getJsonObject(0).getString("description"))
    }

    // 场景：删除必须匹配当前版本，并由数据库级联删除子表
    @Test
    fun `删除应校验版本并级联清理子表`() {
        // Given：已创建包含一条明细的文档。
        val created = createDocument("待删除主题", JsonArray().add(line("待删除明细", "只读值")))
        val id = UUID.fromString(created.getString("id"))

        // When：先使用过期版本删除，再使用当前版本删除。
        val staleDelete = await(store.delete(definition.doctype, definition, id, 0L, context))
        val currentDelete = await(store.delete(definition.doctype, definition, id, 1L, context))

        // Then：过期版本不影响记录；当前版本删除成功且子表由外键级联清理。
        assertEquals(false, staleDelete)
        assertEquals(true, currentDelete)
        assertNull(getDocument(id.toString()))
        val childCount = await(
            pool.preparedQuery("SELECT count(*) AS total FROM \"$schema\".document_line WHERE pg_store_test_document_id = $1")
                .execute(io.vertx.sqlclient.Tuple.of(id))
                .map { rows -> rows.first().getLong("total") },
        )
        assertEquals(0L, childCount)
    }

    // 场景：不存在的文档使用任意版本删除都返回未删除
    @Test
    fun `删除不存在的文档应返回 false`() {
        // Given：生成一个数据库中不存在的文档 ID。
        val missingId = UUID.randomUUID()

        // When：尝试按指定版本删除。
        val deleted = await(store.delete(definition.doctype, definition, missingId, 1L, context))

        // Then：Store 返回 false，不会误报删除成功。
        assertEquals(false, deleted)
    }

    // 场景：列表快照事务释放唯一连接后再加载 Link 展示值
    @Test
    fun `列表应在快照事务释放后加载关联显示值`() {
        // Given：列表含有 Link 字段，且专用连接池最多只允许一个连接。
        execute("""ALTER TABLE "$schema".document ADD COLUMN supplier_id UUID""")
        execute("""CREATE TABLE "$schema".supplier (id UUID PRIMARY KEY, supplier_name TEXT NOT NULL)""")
        val linkRegistry = MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "PG Store Test Document")
                    .put("table", "$schema.document")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text"))
                            .add(JsonObject().put("name", "protected_value").put("type", "Text"))
                            .add(
                                JsonObject()
                                    .put("name", "supplier")
                                    .put("type", "Link")
                                    .put("target", "PG Store Test Supplier"),
                            ),
                    ),
                JsonObject()
                    .put("doctype", "PG Store Test Supplier")
                    .put("table", "$schema.supplier")
                    .put("displayField", "supplier_name")
                    .put(
                        "fields",
                        JsonArray().add(JsonObject().put("name", "supplier_name").put("type", "Text")),
                    ),
            ),
        )
        val linkDefinition = linkRegistry.get("PG Store Test Document")
        val supplierId = UUID.randomUUID()
        val documentId = UUID.randomUUID()
        execute(
            """INSERT INTO "$schema".supplier (id, supplier_name) VALUES ('$supplierId', '单连接池供应商')""",
        )
        execute(
            """
            INSERT INTO "$schema".document
                (id, version, created_by, created_at, modified_by, modified_at, subject, protected_value, supplier_id)
            VALUES ('$documentId', 1, '${context.userId}', now(), '${context.userId}', now(), '关联主题', '只读值', '$supplierId')
            """.trimIndent(),
        )
        val singleConnectionPool =
            PgBuilder.pool()
                .with(PoolOptions().setMaxSize(1))
                .connectingTo(
                    PgConnectOptions()
                        .setHost(postgres.host)
                        .setPort(postgres.getMappedPort(5432))
                        .setDatabase(postgres.databaseName)
                        .setUser(postgres.username)
                        .setPassword(postgres.password),
                )
                .using(vertx)
                .build()
        try {
            val linkStore = PgDocumentStore(singleConnectionPool, linkRegistry)

            // When：通过唯一连接执行列表查询，并加载关联档案展示字段。
            val listed =
                linkStore.list(linkDefinition.doctype, linkDefinition, 1, 20, DocumentListQuery(), context)
                    .toCompletionStage()
                    .toCompletableFuture()
                    .get(5, TimeUnit.SECONDS)

            // Then：查询及时完成，且返回 Link 对应的档案名称。
            assertEquals(1L, listed.getLong("total"))
            assertEquals(
                "单连接池供应商",
                listed.getJsonArray("items").getJsonObject(0).getString("supplier_display"),
            )
        } finally {
            await(singleConnectionPool.close())
        }
    }

    // 场景：主列表和子表的 Link 展示值按目标表及展示字段批量加载
    @Test
    fun `列表和子表应批量加载 Link 展示值`() {
        // Given：主表有两个指向同一目标的 Link 字段，多个主表和子表行共享目标表。
        execute("""ALTER TABLE "$schema".document ADD COLUMN supplier_id UUID, ADD COLUMN alternate_supplier_id UUID""")
        execute("""ALTER TABLE "$schema".document_line ADD COLUMN supplier_id UUID""")
        execute("""CREATE TABLE "$schema".supplier (id UUID PRIMARY KEY, supplier_name TEXT NOT NULL)""")

        val supplierOne = UUID.randomUUID()
        val supplierTwo = UUID.randomUUID()
        val supplierThree = UUID.randomUUID()
        val supplierFour = UUID.randomUUID()
        execute(
            "INSERT INTO \"$schema\".supplier (id, supplier_name) VALUES " +
                "('$supplierOne', '供应商 A'), ('$supplierTwo', '供应商 B'), " +
                "('$supplierThree', '供应商 C'), ('$supplierFour', '供应商 D')",
        )

        val documentOne = UUID.randomUUID()
        val documentTwo = UUID.randomUUID()
        val lineOne = UUID.randomUUID()
        val lineTwo = UUID.randomUUID()
        val lineThree = UUID.randomUUID()
        val auditUser = context.userId.toString()
        execute(
            "INSERT INTO \"$schema\".document " +
                "(id, version, created_by, created_at, modified_by, modified_at, subject, protected_value, supplier_id, alternate_supplier_id) VALUES " +
                "('$documentOne', 1, '$auditUser', now(), '$auditUser', now(), '单据 A', '只读值', '$supplierOne', '$supplierTwo'), " +
                "('$documentTwo', 1, '$auditUser', now(), '$auditUser', now(), '单据 B', '只读值', '$supplierThree', '$supplierFour')",
        )
        execute(
            "INSERT INTO \"$schema\".document_line " +
                "(id, pg_store_test_document_id, line_no, description, protected_line_value, supplier_id) VALUES " +
                "('$lineOne', '$documentOne', 1, '明细 A1', '只读值', '$supplierThree'), " +
                "('$lineTwo', '$documentOne', 2, '明细 A2', '只读值', '$supplierFour'), " +
                "('$lineThree', '$documentTwo', 1, '明细 B1', '只读值', '$supplierOne')",
        )

        val linkRegistry = MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "PG Store Test Document")
                    .put("table", "$schema.document")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text"))
                            .add(JsonObject().put("name", "protected_value").put("type", "Text").put("readOnly", true))
                            .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "PG Store Test Supplier"))
                            .add(JsonObject().put("name", "alternate_supplier").put("type", "Link").put("target", "PG Store Test Supplier"))
                            .add(JsonObject().put("name", "lines").put("type", "Table").put("target", "pg_store_test_line")),
                    ),
                JsonObject()
                    .put("doctype", "PG Store Test Line")
                    .put("table", "$schema.document_line")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "description").put("type", "Text"))
                            .add(JsonObject().put("name", "protected_line_value").put("type", "Text").put("readOnly", true))
                            .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "PG Store Test Supplier")),
                    ),
                JsonObject()
                    .put("doctype", "PG Store Test Supplier")
                    .put("table", "$schema.supplier")
                    .put("displayField", "supplier_name")
                    .put("fields", JsonArray().add(JsonObject().put("name", "supplier_name").put("type", "Text"))),
            ),
        )
        val linkDefinition = linkRegistry.get("PG Store Test Document")
        val displayQueryCount = AtomicInteger()
        val countingPool = Proxy.newProxyInstance(
            Pool::class.java.classLoader,
            arrayOf(Pool::class.java),
        ) { _, method, arguments ->
            val sql = arguments?.firstOrNull() as? String
            if (method.name == "preparedQuery" && sql?.contains("AS display_value") == true) {
                displayQueryCount.incrementAndGet()
            }
            method.invoke(pool, *(arguments ?: emptyArray()))
        } as Pool
        val linkStore = PgDocumentStore(countingPool, linkRegistry)

        // When：列出多个主单据，每个主单据有两个 Link 字段。
        val listed = await(
            linkStore.list(linkDefinition.doctype, linkDefinition, 1, 20, DocumentListQuery(), context),
        )
        val listedBySubject = listed.getJsonArray("items")
            .map { it as JsonObject }
            .associateBy { it.getString("subject") }

        // Then：同一目标表及展示字段只执行一次批量查询，两个 Link 字段均正确回填。
        assertEquals(2L, listed.getLong("total"))
        assertEquals(1, displayQueryCount.get())
        assertEquals("供应商 A", listedBySubject.getValue("单据 A").getString("supplier_display"))
        assertEquals("供应商 B", listedBySubject.getValue("单据 A").getString("alternate_supplier_display"))

        // When：读取单据及其多条子表行，分别批量加载主表和子表的 Link 展示值。
        displayQueryCount.set(0)
        val loaded = await(linkStore.get(linkDefinition.doctype, linkDefinition, documentOne, context))!!

        // Then：主表两个 Link 字段合并为一次查询，子表所有行合并为另一次查询。
        assertEquals(2, displayQueryCount.get())
        assertEquals("供应商 A", loaded.getString("supplier_display"))
        assertEquals("供应商 B", loaded.getString("alternate_supplier_display"))
        val loadedLines = loaded.getJsonArray("lines")
        assertEquals(2, loadedLines.size())
        assertEquals("供应商 C", loadedLines.getJsonObject(0).getString("supplier_display"))
        assertEquals("供应商 D", loadedLines.getJsonObject(1).getString("supplier_display"))
    }

    // 场景：PostgreSQL 唯一约束冲突转换为可展示的字段校验错误
    @Test
    fun `唯一字段冲突应映射为业务冲突`() {
        // Given：数据库中的主题字段具有与 Metadata 一致的唯一约束。
        createDocument("唯一主题", JsonArray())

        // When：再次创建相同主题的文档。
        val failure = assertThrows(CompletionException::class.java) {
            createDocument("唯一主题", JsonArray())
        }

        // Then：PostgreSQL 23505 被映射为 409 可识别的业务错误，并定位到主题字段。
        val validation = failure.cause as DocumentValidationException
        assertEquals("UNIQUE_CONFLICT", validation.code)
        assertEquals("subject", validation.field)
    }

    // 场景：搜索和结构化 contains 中的 SQL LIKE 通配符应按字面量匹配
    @Test
    fun `搜索和 contains 筛选应转义 LIKE 通配符`() {
        // Given：数据中分别存在百分号、下划线、转义字符和普通字符。
        val percentDocument = createDocument("needle%marker", JsonArray())
        val underscoreDocument = createDocument("needle_marker", JsonArray())
        val escapeDocument = createDocument("needle!marker", JsonArray())
        createDocument("needleXmarker", JsonArray())

        // When：分别使用三种特殊字符执行普通搜索和 contains 筛选。
        val expectedByTerm = listOf(
            "%" to percentDocument,
            "_" to underscoreDocument,
            "!" to escapeDocument,
        )
        expectedByTerm.forEach { (term, expected) ->
            val searchResult = await(
                store.list(
                    definition.doctype,
                    definition,
                    1,
                    20,
                    DocumentListQuery(search = term, searchFields = listOf("subject")),
                    context,
                ),
            )
            val containsResult = await(
                store.list(
                    definition.doctype,
                    definition,
                    1,
                    20,
                    DocumentListQuery(
                        filters = JsonObject()
                            .put("type", "condition")
                            .put("field", "subject")
                            .put("operator", "contains")
                            .put("value", term),
                    ),
                    context,
                ),
            )

            // Then：搜索和 contains 都只命中字面包含该特殊字符的记录。
            val expectedIds = listOf(expected.getString("id"))
            assertEquals(expectedIds, searchResult.getJsonArray("items").map { (it as JsonObject).getString("id") })
            assertEquals(expectedIds, containsResult.getJsonArray("items").map { (it as JsonObject).getString("id") })
        }
    }

    // 场景：全部数据查询必须有硬上限，避免无界读取
    @Test
    fun `全部查询超过上限时应拒绝无界读取`() {
        // Given：数据库中一次性插入超过全部查询上限的记录。
        val userId = context.userId
        execute(
            """
            INSERT INTO "$schema".document
                (id, version, created_by, created_at, modified_by, modified_at, subject)
            SELECT md5(series::text)::uuid, 1, '$userId'::uuid, clock_timestamp(),
                   '$userId'::uuid, clock_timestamp(), 'bulk-' || series::text
            FROM generate_series(1, 5001) AS series
            """.trimIndent(),
        )

        // When：请求 pageSize=0 的全部记录。
        val failure = assertThrows(CompletionException::class.java) {
            await(store.list(definition.doctype, definition, 1, 0, DocumentListQuery(), context))
        }

        // Then：Store 在加载文档前拒绝超过上限的无界读取。
        assertEquals("RESULT_LIMIT_EXCEEDED", (failure.cause as DocumentValidationException).code)
    }

    private fun createDocument(subject: String, lines: JsonArray): JsonObject =
        await(
            store.create(
                definition.doctype,
                definition,
                JsonObject()
                    .put("subject", subject)
                    .put("protected_value", "主表只读值")
                    .put("lines", lines),
                context,
            ),
        )

    private fun updateDocument(
        id: String,
        version: Long,
        subject: String,
        lines: JsonArray,
    ): JsonObject? =
        await(
            store.update(
                definition.doctype,
                definition,
                UUID.fromString(id),
                version,
                JsonObject()
                    .put("subject", subject)
                    .put("protected_value", "主表只读值")
                    .put("lines", lines),
                context,
            ),
        )

    private fun getDocument(id: String): JsonObject? =
        await(store.get(definition.doctype, definition, UUID.fromString(id), context))

    private fun line(description: String, protectedValue: String): JsonObject =
        JsonObject()
            .put("description", description)
            .put("protected_line_value", protectedValue)

    private fun execute(sql: String) {
        await(pool.query(sql).execute())
    }

    private fun <T> await(future: Future<T>): T =
        future.toCompletionStage().toCompletableFuture().join()
}
