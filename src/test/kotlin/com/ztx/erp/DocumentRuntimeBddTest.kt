package com.ztx.erp

import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.DocumentListQuery
import com.ztx.erp.runtime.DocumentNumberRule
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.ZExtend
import com.ztx.erp.runtime.ExternalReferenceProvider
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.UUID
import java.util.concurrent.CompletionException

class DocumentRuntimeBddTest {
    // 场景：元数据引用不存在的 DocType 时必须在加载阶段拒绝
    @Test
    fun `Link 字段引用未知目标时应报告元数据位置`() {
        // Given：采购订单元数据声明了不存在的 Link 目标。
        val invalid =
            JsonObject()
                .put("doctype", "Sample Document")
                .put("name", "sample_document")
                .put("table", "test.sample_document")
                .put(
                    "fields",
                    JsonArray().add(
                        JsonObject().put("name", "supplier").put("type", "Link").put("target", "Missing Supplier"),
                    ),
                )

        // When：构建元数据 Runtime。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：加载失败并指出关联字段位置。
        assertTrue(failure.message!!.contains("fields.supplier.target"))
    }

    // 场景：视图引用不存在的字段时必须在发布阶段拒绝
    @Test
    fun `视图引用未知字段时应定位视图定义`() {
        // Given：采购订单元数据列表视图引用了未定义字段。
        val invalid =
            JsonObject()
                .put("doctype", "Sample Document")
                .put("name", "sample_document")
                .put("table", "test.sample_document")
                .put("fields", JsonArray().add(JsonObject().put("name", "supplier").put("type", "Text")))
                .put(
                    "views",
                    JsonObject().put("list", JsonObject().put("fields", JsonArray().add("missing_field"))),
                )

        // When：执行元数据语义验证。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：错误指出视图字段引用问题。
        assertTrue(failure.message!!.contains("views.list.fields"))
    }

    // 场景：元数据字段名称不符合约定时必须拒绝
    @Test
    fun `非法字段名称应在元数据解析时被拒绝`() {
        // Given：元数据字段名包含非法字符。
        val invalid =
            JsonObject()
                .put("doctype", "Sample Document")
                .put("name", "sample_document")
                .put("table", "test.sample_document")
                .put("fields", JsonArray().add(JsonObject().put("name", "bad-name").put("type", "Text")))

        // When：执行元数据验证。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：错误定位到非法字段。
        assertTrue(failure.message!!.contains("fields.bad-name"))
    }

    // 场景：应用启动时自动发现所有模块的 DocType 元数据
    @Test
    fun `加载全部模块元数据时应自动发现五个 DocType`() {
        // Given：各业务模块的 DocType 元数据均已随应用打包。
        // When：创建完整 MetadataRegistry。
        val registry = MetadataRegistry.loadAll()

        // Then：五个根 DocType 均被发现，且数据库映射互不相同。
        assertEquals(
            setOf("Purchase Order", "Supplier", "Item", "Work Order", "Option Dictionary"),
            registry.all().map { it.doctype }.toSet(),
        )
        assertEquals("md.supplier", registry.get("Supplier").table)
        assertEquals("md.item", registry.get("Item").table)
        assertEquals("pur.purchase_order", registry.get("Purchase Order").table)
        assertEquals("mfg.work_order", registry.get("Work Order").table)
        assertEquals("md.option_dictionary", registry.get("Option Dictionary").table)
        assertEquals("Work Order", registry.raw("work_order").getString("doctype"))
    }

    // 场景：重复 DocType 注册时报告全部冲突资源路径。
    @Test
    fun `重复 DocType 应报告全部冲突资源路径`() {
        val metadata = MetadataRegistry.loadAll().raw("work_order")
        val failure =
            assertThrows(MetadataException::class.java) {
                MetadataRegistry.fromResources(
                    listOf(
                        "apps/manufacturing/work_order/work_order.json" to metadata,
                        "apps/custom/work_order.json" to metadata.copy(),
                    ),
                )
            }

        assertTrue(failure.message!!.contains("apps/custom/work_order.json"))
    }

    // 场景：缺少外部 Link 提供者时 Runtime 拒绝启动。
    @Test
    fun `未注册外部 Link 提供者时 Runtime 应拒绝启动`() {
        assertThrows(IllegalArgumentException::class.java) {
            DocumentRuntime(MetadataRegistry.loadAll(), FakeDocumentStore())
        }
    }

    // 场景：模块资源目录缺失时 Metadata 加载明确失败。
    @Test
    fun `模块资源目录缺失时应明确失败`() {
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.loadAll(ClassLoader.getPlatformClassLoader())
        }
    }

    // 场景：不同 DocType 推导出相同技术标识时拒绝注册。
    @Test
    fun `doctype 推导出的技术标识重复时应拒绝注册`() {
        val workOrder = MetadataRegistry.loadAll().raw("work_order")
        val anotherDocType = workOrder.copy().put("doctype", "Work-Order")

        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromResources(
                listOf(
                    "apps/manufacturing/work_order/work_order.json" to workOrder,
                    "apps/custom/custom_work_order.json" to anotherDocType,
                ),
            )
        }
    }

    // 场景：Metadata 根级技术名称由 doctype 推导，字段级 name 保持现有语义
    @Test
    fun doctypeDerivesTechnicalNameAndKeepsFieldName() {
        // Given：旧格式 Metadata 含有冗余根级 name，字段定义继续使用 fields[].name。
        val legacy = JsonObject()
            .put("doctype", "Asset Registry")
            .put("name", "legacy_asset_key")
            .put("table", "ast.asset_registry")
            .put("fields", JsonArray().add(JsonObject().put("name", "asset_name").put("type", "Text")))
        // When：由 Registry 解析并读取原始 Metadata。
        val registry = MetadataRegistry.from(legacy)
        val raw = registry.raw("asset_registry")
        // Then：技术标识来自 doctype，根级 name 不再下发，fields[].name 原样保留。
        assertEquals("asset_registry", registry.get("asset_registry").name)
        assertTrue(!raw.containsKey("name"))
        assertEquals("asset_name", raw.getJsonArray("fields").getJsonObject(0).getString("name"))
    }

    // 场景：业务钩子可补齐必填派生字段，但钩子执行前必须拒绝错误字段类型
    @Test
    fun `结构校验先于业务钩子且必填校验在钩子后执行`() {
        // Given：DocType 有一个由 beforeSave 自动填充的必填派生字段。
        val metadata = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Hooked Document")
                .put("table", "test.hooked_document")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "subject").put("type", "Text"))
                    .add(JsonObject().put("name", "derived_value").put("type", "Text").put("required", true))),
        )
        val behavior = RequiredFieldExtension()
        val registry = DocumentBehaviorRegistry.discover(metadata, additionalInstances = listOf(behavior))
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store, behaviors = registry)

        // When：先创建缺少派生字段的记录，再提交类型错误的主题。
        val created = runtime.create("hooked_document", JsonObject().put("subject", "有效主题"))
            .toCompletionStage().toCompletableFuture().join()
        val failure = assertThrows(DocumentValidationException::class.java) {
            runtime.create("hooked_document", JsonObject().put("subject", 123))
        }

        // Then：钩子填充的必填字段通过最终校验；结构错误在钩子运行前被拒绝。
        assertEquals("由业务钩子生成", created.getString("derived_value"))
        assertEquals(1, behavior.beforeSaveCalls)
        assertEquals("INVALID_TYPE", failure.code)
    }

    @ZExtend("Hooked Document")
    private class RequiredFieldExtension : DocumentBehaviorExtension {
        var beforeSaveCalls = 0

        override fun beforeSave(document: JsonObject, context: DocumentContext) {
            beforeSaveCalls++
            document.put("derived_value", "由业务钩子生成")
        }
    }

    // 场景：系统编号规则生成主编号并拒绝客户端伪造
    @Test
    fun `自动编号规则应生成具体业务编号并拒绝客户端伪造`() {
        // Given：DocType 声明唯一业务编号字段，编号规则配置为 AUTO。
        val metadata = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Generated Number Document")
                .put("table", "test.generated_number_document")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "document_no").put("type", "Text").put("required", true).put("unique", true))
                    .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))),
        )
        val store = FakeDocumentStore().apply {
            numberRule = DocumentNumberRule(
                doctype = "Generated Number Document",
                numberField = "document_no",
                mode = "AUTO",
                pattern = "GCD-{SEQ:4}",
                resetPeriod = "NEVER",
                allowEditAfterCreate = false,
            )
        }
        val runtime = DocumentRuntime(metadata, store)

        // When：不提交编号创建记录，再尝试提交伪造编号。
        val created = runtime.create("generated_number_document", JsonObject().put("subject", "测试订单"))
            .toCompletionStage().toCompletableFuture().join()
        val failure = assertThrows(CompletionException::class.java) {
            runtime.create("generated_number_document", JsonObject().put("document_no", "GCD-FORGED").put("subject", "伪造订单"))
                .toCompletionStage().toCompletableFuture().join()
        }

        // Then：Runtime 调用统一编号机制，且拒绝客户端指定的自动编号。
        assertEquals("GCD-0001", created.getString("document_no"))
        assertEquals("READ_ONLY", (failure.cause as DocumentValidationException).code)
        assertEquals(1, store.createCalls)
    }

    // 场景：手工编号在保存前必须通过同租户和 DocType 范围内的唯一性检查
    @Test
    fun manualNumberIsRejectedWhenAlreadyUsed() {
        // Given：DocType 的唯一业务编号采用 MANUAL 模式，Store 表示该编号已被占用。
        val metadata = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Manual Number Document")
                .put("table", "test.manual_number_document")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "document_no").put("type", "Text").put("required", true).put("unique", true))
                    .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))),
        )
        val store = FakeDocumentStore().apply {
            numberRule = DocumentNumberRule(
                doctype = "Manual Number Document",
                numberField = "document_no",
                mode = "MANUAL",
                pattern = null,
                resetPeriod = "NEVER",
                allowEditAfterCreate = false,
            )
            numberAvailable = false
        }
        val runtime = DocumentRuntime(metadata, store)

        // When：用户提交已存在的手工编号。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.create(
                "manual_number_document",
                JsonObject().put("document_no", "MAT-001").put("subject", "重复物料编号"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：后端返回重复编号错误，且数据库 Store 没有收到创建请求。
        assertEquals("DUPLICATE_NUMBER", (failure.cause as DocumentValidationException).code)
        assertEquals(0, store.createCalls)
    }

    // 场景：供应商和物料通过同一套元数据 Runtime 创建
    @Test
    fun `供应商和物料应通过通用 Runtime 创建`() {
        // Given：已注册 Supplier 和 Item 两个 DocType。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(MetadataRegistry.loadAll(), store, externalReferences = testExternalReferences())

        // When：分别通过通用 Runtime 创建供应商和物料。
        val supplier =
            runtime
                .create(
                    "supplier",
                    JsonObject().put("supplier_code", "SUP-001").put("supplier_name", "测试供应商"),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()
        val item =
            runtime
                .create(
                    "item",
                    JsonObject().put("item_code", "ITEM-001").put("item_name", "测试物料").put("item_type", "Raw Material"),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：两个 DocType 均由相同的 Store 接口处理。
        assertEquals("SUP-001", supplier.getString("supplier_code"))
        assertEquals("Active", supplier.getString("status"))
        assertEquals("ITEM-001", item.getString("item_code"))
        assertEquals(2, store.createCalls)
    }

    // 场景：供应商关联选择应同时提供名称和业务编号
    @Test
    fun `供应商关联选项应返回名称和供应商编号`() {
        // Given：供应商档案同时具有名称和唯一业务编号。
        val supplierId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", supplierId.toString())
                .put("supplier_code", "SUP-001")
                .put("supplier_name", "测试供应商")
                .put("status", "Active")
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：分别搜索供应商候选项并按 UUID 恢复已选项。
        val searched = runtime.searchReferences("Supplier", "测试供应商", 20)
            .toCompletionStage().toCompletableFuture().join().getJsonObject(0)
        val searchedByCode = runtime.searchReferences("Supplier", "SUP-001", 20)
            .toCompletionStage().toCompletableFuture().join().getJsonObject(0)
        val selected = runtime.getReference("Supplier", supplierId.toString())
            .toCompletionStage().toCompletableFuture().join()

        // Then：两个入口都返回显示名称和业务编号，稳定关联键仍然是 UUID。
        assertEquals(supplierId.toString(), searched.getString("id"))
        assertEquals("测试供应商", searched.getString("label"))
        assertEquals("SUP-001", searched.getString("description"))
        assertEquals(supplierId.toString(), searchedByCode.getString("id"))
        assertEquals("测试供应商", searchedByCode.getString("label"))
        assertEquals("SUP-001", searchedByCode.getString("description"))
        assertEquals(supplierId.toString(), selected!!.getString("id"))
        assertEquals("测试供应商", selected.getString("label"))
        assertEquals("SUP-001", selected.getString("description"))
    }

    // 场景：Link Metadata 静态与动态筛选必须共同限制关联候选项
    @Test
    fun `Link 搜索应同时应用静态和动态 Metadata 筛选`() {
        // Given：采购订单供应商 Link 声明状态静态条件和区域动态条件。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("displayField", "supplier_name")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier_code").put("type", "Text").put("unique", true))
                .add(JsonObject().put("name", "supplier_name").put("type", "Text"))
                .add(JsonObject().put("name", "status").put("type", "Select").put("options", JsonArray().add("Active").add("Disabled")))
                .add(JsonObject().put("name", "region").put("type", "Text")))
        val purchaseOrder = JsonObject()
            .put("doctype", "Filtered Purchase Order")
            .put("table", "test.purchase_order")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier")
                    .put("filters", JsonObject()
                        .put("status", "Active")
                        .put("region", JsonObject().put("field", "region"))))
                .add(JsonObject().put("name", "region").put("type", "Text")))
        val registry = MetadataRegistry.fromAll(listOf(purchaseOrder, supplier))
        val supplierId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", supplierId.toString())
                .put("supplier_code", "SUP-001")
                .put("supplier_name", "华东供应商")
                .put("status", "Active")
                .put("region", "华东")
        }
        val runtime = DocumentRuntime(registry, store, testExternalReferences())

        // When：以相同区域搜索，再以不同区域和未填写区域搜索。
        val matching = runtime.searchReferences(
            "Supplier", "", 20, "Filtered Purchase Order", "supplier", JsonObject().put("region", "华东"),
        ).toCompletionStage().toCompletableFuture().join()
        val mismatching = runtime.searchReferences(
            "Supplier", "", 20, "Filtered Purchase Order", "supplier", JsonObject().put("region", "华南"),
        ).toCompletionStage().toCompletableFuture().join()
        val missingDependency = runtime.searchReferences(
            "Supplier", "", 20, "Filtered Purchase Order", "supplier", JsonObject(),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：只有同时满足状态和区域条件的供应商可以出现在候选项中，缺少依赖值时不放宽结果。
        assertEquals(1, matching.size())
        assertEquals(supplierId.toString(), matching.getJsonObject(0).getString("id"))
        assertEquals(0, mismatching.size())
        assertEquals(0, missingDependency.size())
    }

    // 场景：主表和子表的同目标 Link 应合并批量查询并保留缺失引用定位
    @Test
    fun `保存单据应按目标 DocType 批量校验主表和子表 Link`() {
        // Given：主表和明细都引用同一供应商，主表还引用另一种 DocType。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("fields", JsonArray().add(JsonObject().put("name", "supplier_name").put("type", "Text")))
        val item = JsonObject()
            .put("doctype", "Item")
            .put("table", "test.item")
            .put("fields", JsonArray().add(JsonObject().put("name", "item_name").put("type", "Text")))
        val line = JsonObject()
            .put("doctype", "Reference Batch Line")
            .put("table", "test.reference_batch_line")
            .put("fields", JsonArray().add(
                JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"),
            ))
        val document = JsonObject()
            .put("doctype", "Reference Batch Document")
            .put("table", "test.reference_batch_document")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "alternate_supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "item").put("type", "Link").put("target", "Item"))
                .add(JsonObject().put("name", "lines").put("type", "Table").put("target", "reference_batch_line")))
        val registry = MetadataRegistry.fromAll(listOf(document, line, supplier, item))
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(registry, store, testExternalReferences())
        val supplierId = UUID.randomUUID()
        val itemId = UUID.randomUUID()
        val data = JsonObject()
            .put("supplier", supplierId.toString())
            .put("alternate_supplier", supplierId.toString())
            .put("item", itemId.toString())
            .put("lines", JsonArray().add(JsonObject().put("supplier", supplierId.toString())))

        // When：保存包含重复供应商引用、不同目标和子表引用的单据。
        runtime.create("reference_batch_document", data).toCompletionStage().toCompletableFuture().join()

        // Then：每个目标 DocType 只批量查询一次，重复 UUID 去重，且缺失引用仍定位到原字段。
        assertEquals(2, store.existingIdsQueries.size)
        assertEquals(setOf(supplierId), store.existingIdsQueries.single { it.first == "Supplier" }.second)
        assertEquals(setOf(itemId), store.existingIdsQueries.single { it.first == "Item" }.second)

        // Given：再准备一个不存在的供应商 ID，并让测试 Store 将其视为缺失记录。
        val missingSupplierId = UUID.randomUUID()
        store.missingReferenceIds += "Supplier" to missingSupplierId

        // When：提交缺失的供应商引用。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.create(
                "reference_batch_document",
                data.copy().put("supplier", missingSupplierId.toString()),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：缺失引用保持原有错误码和字段路径，且不写入主单。
        val validation = failure.cause as DocumentValidationException
        assertEquals("INVALID_REFERENCE", validation.code)
        assertEquals("supplier", validation.field)
        assertEquals(1, store.createCalls)

        // Given：准备不符合 UUID 格式的关联值。
        val invalidReference = "not-a-uuid"

        // When：使用非法 ID 保存单据。
        val invalidIdValidation = assertThrows(DocumentValidationException::class.java) {
            runtime.create(
                "reference_batch_document",
                data.copy().put("supplier", invalidReference),
            )
        }

        // Then：Runtime 在批量查询前拒绝非法 ID，并保持字段路径且不写入主单。
        assertEquals("INVALID_ID", invalidIdValidation.code)
        assertEquals("supplier", invalidIdValidation.field)
        assertEquals(1, store.createCalls)
    }

    // 场景：保存单据时服务端必须重新校验 Link 的 Metadata 筛选条件
    @Test
    fun `保存单据时应拒绝不符合 Link 筛选条件的关联记录`() {
        // Given：供应商记录满足 Active 和华东条件，采购订单 Link 配置相同筛选。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("displayField", "supplier_name")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier_name").put("type", "Text"))
                .add(JsonObject().put("name", "status").put("type", "Select").put("options", JsonArray().add("Active").add("Disabled")))
                .add(JsonObject().put("name", "region").put("type", "Text")))
        val purchaseOrder = JsonObject()
            .put("doctype", "Filtered Purchase Order")
            .put("table", "test.purchase_order")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier")
                    .put("required", true)
                    .put("filters", JsonObject().put("status", "Active").put("region", JsonObject().put("field", "region"))))
                .add(JsonObject().put("name", "region").put("type", "Text")))
        val supplierId = UUID.nameUUIDFromBytes("supplier-1".toByteArray()).toString()
        val validStore = FakeDocumentStore().apply {
            currentDocument = JsonObject().put("id", supplierId).put("supplier_name", "华东供应商")
                .put("status", "Active").put("region", "华东")
        }
        val validRuntime = DocumentRuntime(MetadataRegistry.fromAll(listOf(purchaseOrder.copy(), supplier.copy())), validStore, testExternalReferences())

        // When：使用匹配依赖值创建，再尝试伪造不匹配的区域值。
        validRuntime.create("filtered_purchase_order", JsonObject().put("supplier", supplierId).put("region", "华东"))
            .toCompletionStage().toCompletableFuture().join()
        val invalid = assertThrows(CompletionException::class.java) {
            validRuntime.create("filtered_purchase_order", JsonObject().put("supplier", supplierId).put("region", "华南"))
                .toCompletionStage().toCompletableFuture().join()
        }

        // Then：合法关联允许保存，伪造筛选上下文不能绕过服务端校验。
        assertEquals(1, validStore.createCalls)
        assertEquals("INVALID_REFERENCE_FILTER", (invalid.cause as DocumentValidationException).code)
    }

    // 场景：Link 筛选必须引用存在且类型兼容的源字段和目标字段
    @Test
    fun `Link 筛选引用未知字段或不兼容类型时应拒绝元数据`() {
        // Given：目标字段为 Text，源字段为 Date，二者类型不兼容。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("fields", JsonArray().add(JsonObject().put("name", "region").put("type", "Text")))
        val purchaseOrder = JsonObject()
            .put("doctype", "Filtered Purchase Order")
            .put("table", "test.purchase_order")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier")
                    .put("filters", JsonObject().put("region", JsonObject().put("field", "order_date"))))
                .add(JsonObject().put("name", "order_date").put("type", "Date")))

        // When：注册包含不兼容动态筛选的 Metadata。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            MetadataRegistry.fromAll(listOf(purchaseOrder, supplier))
        }

        // Then：发布阶段拒绝不兼容配置，并指出 Link filters 的位置。
        assertTrue(failure.message!!.contains("filters.region"))
    }

    // 场景：通用 Runtime 删除必须使用当前版本号，版本冲突时不得调用 Store
    @Test
    fun `通用 Runtime 删除应校验版本并执行租户范围删除`() {
        // Given：供应商记录当前版本为 3，Store 具备删除能力。
        val id = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject().put("id", id.toString()).put("version", 3L)
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：先用当前版本删除，再用旧版本尝试删除。
        val deleted = runtime.delete("supplier", id.toString(), 3L)
            .toCompletionStage().toCompletableFuture().join()
        val conflict = assertThrows(CompletionException::class.java) {
            runtime.delete("supplier", id.toString(), 2L)
                .toCompletionStage().toCompletableFuture().join()
        }

        // Then：当前版本删除成功；旧版本触发冲突，Store 只收到一次删除请求。
        assertTrue(deleted)
        assertEquals(1, store.deleteCalls)
        assertEquals("VERSION_CONFLICT", (conflict.cause as DocumentValidationException).code)
    }

    // 场景：字典 Select 必须使用当前租户字典中仍启用的稳定编码
    @Test
    fun `字典 Select 应拒绝不存在或已停用的字典项`() {
        // Given：供应商状态由租户维护的 record_status 字典提供，且 Disabled 选项已停用。
        val store = FakeDocumentStore().apply {
            disabledDictionaryOptions += "record_status" to "Disabled"
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：创建记录时提交一个不存在的值，再提交一个已停用的字典项。
        val unknownFailure = assertThrows(CompletionException::class.java) {
            runtime.create(
                "supplier",
                JsonObject().put("supplier_code", "SUP-UNKNOWN").put("supplier_name", "未知状态供应商").put("status", "Unknown"),
            ).toCompletionStage().toCompletableFuture().join()
        }
        val disabledFailure = assertThrows(CompletionException::class.java) {
            runtime.create(
                "supplier",
                JsonObject().put("supplier_code", "SUP-DISABLED").put("supplier_name", "停用状态供应商").put("status", "Disabled"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：两种无效值均在写入 Store 前被拒绝。
        assertEquals("INVALID_OPTION", (unknownFailure.cause as DocumentValidationException).code)
        assertEquals("INVALID_OPTION", (disabledFailure.cause as DocumentValidationException).code)
        assertEquals(0, store.createCalls)
    }

    // 场景：历史单据已有状态被停用后仍能编辑其他字段
    @Test
    fun `历史单据保留已停用字典值时仍允许修改其他字段`() {
        // Given：供应商已有 Disabled 状态，该选项后来被字典管理员停用。
        val id = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            disabledDictionaryOptions += "record_status" to "Disabled"
            currentDocument = JsonObject()
                .put("id", id.toString())
                .put("version", 2L)
                .put("supplier_code", "SUP-OLD")
                .put("supplier_name", "旧供应商名称")
                .put("status", "Disabled")
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：用户只修改供应商名称，原有停用状态保持不变。
        val updated = runtime.update(
            "supplier",
            id.toString(),
            JsonObject()
                .put("version", 2L)
                .put("supplier_code", "SUP-OLD")
                .put("supplier_name", "更新后的供应商名称")
                .put("status", "Disabled"),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：原状态值不被强制清空，其他字段可正常保存。
        assertEquals("Disabled", updated?.getString("status"))
        assertEquals("更新后的供应商名称", updated?.getString("supplier_name"))
        assertEquals(3L, updated?.getLong("version"))
    }

    // 场景：即使只提交部分字段，也不能修改正在被 Metadata 引用的字典编码
    @Test
    fun `已被业务字段引用的字典编码不能通过部分更新修改`() {
        // Given：采购订单状态字段引用 purchase_order_status 字典。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )
        val dictionaryId = UUID.nameUUIDFromBytes("purchase_order_status".toByteArray())

        // When：调用方只提交 dictionary_code 而不提交 items。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.update(
                "option_dictionary",
                dictionaryId.toString(),
                JsonObject()
                    .put("version", 1L)
                    .put("dictionary_code", "archived_purchase_order_status"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：Runtime 在 Store 更新前拒绝，避免 Metadata 引用失效。
        assertEquals("DICTIONARY_CODE_IN_USE", (failure.cause as DocumentValidationException).code)
    }

    // 场景：业务字段正在使用的字典仍可修正显示名称并停用过期选项
    @Test
    fun `被引用字典允许修改标签和停用选项但保留稳定编码`() {
        // Given：采购订单状态字典已被业务字段引用，且包含四条已有选项。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )
        val dictionaryId = UUID.nameUUIDFromBytes("purchase_order_status".toByteArray())
        fun option(index: Int, value: String, label: String, status: String = "Active") =
            JsonObject()
                .put("id", UUID.nameUUIDFromBytes("purchase_order_status-$index".toByteArray()).toString())
                .put("value", value)
                .put("label", label)
                .put("status", status)

        // When：只修改 Draft 显示标签并将该选项停用，其他稳定编码保持不变。
        val updated = runtime.update(
            "option_dictionary",
            dictionaryId.toString(),
            JsonObject()
                .put("version", 1L)
                .put("dictionary_code", "purchase_order_status")
                .put("dictionary_name", "采购订单状态")
                .put("items", JsonArray()
                    .add(option(0, "Draft", "未审核（已调整）", "Disabled"))
                    .add(option(1, "Open", "打开"))
                    .add(option(2, "Closed", "关闭"))
                    .add(option(3, "Cancelled", "取消")),
                ),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：允许标签与使用状态维护，不允许修改字典编码或选项稳定值。
        assertEquals("purchase_order_status", updated?.getString("dictionary_code"))
        assertEquals("未审核（已调整）", updated?.getJsonArray("items")?.getJsonObject(0)?.getString("label"))
        assertEquals("Disabled", updated?.getJsonArray("items")?.getJsonObject(0)?.getString("status"))
    }

    // 场景：被业务 Metadata 引用的字典不允许物理删除
    @Test
    fun `已被业务字段引用的字典档案不能删除`() {
        // Given：采购订单状态字段引用采购订单状态字典。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )
        val dictionaryId = UUID.nameUUIDFromBytes("purchase_order_status".toByteArray())

        // When：请求删除仍被采购订单使用的字典档案。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.delete("option_dictionary", dictionaryId.toString(), 1L)
                .toCompletionStage().toCompletableFuture().join()
        }

        // Then：服务端要求停用而不是删除，避免历史单据失去显示名称。
        assertEquals("DICTIONARY_IN_USE", (failure.cause as DocumentValidationException).code)
    }

    // 场景：业务字段引用字典时，不允许删除字典项或修改其稳定编码
    @Test
    fun `被业务字段引用的字典项只能修改标签或停用`() {
        // Given：采购订单状态字典已被业务字段引用，字典项包含稳定编码。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )
        val dictionaryId = UUID.nameUUIDFromBytes("purchase_order_status".toByteArray())

        // When：提交移除原有字典项的更新。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.update(
                "option_dictionary",
                dictionaryId.toString(),
                JsonObject()
                    .put("version", 1L)
                    .put("dictionary_code", "purchase_order_status")
                    .put("dictionary_name", "采购订单状态")
                    .put("items", JsonArray()),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：拒绝物理删除，必须保留编码并通过 status 停用。
        assertEquals("DICTIONARY_OPTION_IN_USE", (failure.cause as DocumentValidationException).code)
    }

    // 场景：普通 DocType 的 Table 字段由通用 Runtime 校验
    @Test
    fun `通用 Runtime 应按子表元数据校验明细字段`() {
        // Given：注册一个包含 Table 子表的普通 DocType。
        val metadata = workOrderMetadata()
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：提交有效主表和子表明细。
        val created =
            runtime
                .create(
                    "work_order",
                    JsonObject()
                        .put("subject", "装配工单")
                        .put("tasks", JsonArray().add(JsonObject().put("description", "准备物料"))),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：通用 Runtime 保留子表结构并交由同一 Store 处理。
        assertEquals(1, created.getJsonArray("tasks").size())
        assertEquals(1, store.createCalls)
    }

    // 场景：通用 DocType 的子表缺少必填字段时必须拒绝保存
    @Test
    fun `通用 Runtime 应拒绝缺少必填字段的子表明细`() {
        // Given：注册包含必填明细描述字段的 Work Order。
        val metadata = workOrderMetadata()
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：提交缺少 description 的子表行。
        val failure =
            assertThrows(CompletionException::class.java) {
                runtime.create(
                    "work_order",
                    JsonObject()
                        .put("subject", "装配工单")
                        .put("tasks", JsonArray().add(JsonObject())),
                ).toCompletionStage().toCompletableFuture().join()
            }

        // Then：错误定位到明细描述，且 Store 不会被调用。
        val validation = failure.cause as DocumentValidationException
        assertEquals("tasks[0].description", validation.field)
        assertEquals(0, store.createCalls)
    }

    // 场景：通用 Runtime 在保存前限制单个子表的最大行数
    @Test
    fun `通用 Runtime 应拒绝超过上限的子表明细`() {
        // Given：创建包含 1001 行的普通 DocType 子表数据。
        val rows = JsonArray()
        repeat(1_001) { index -> rows.add(JsonObject().put("description", "任务 $index")) }
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(workOrderMetadata(), store)

        // When：提交超过通用子表行数上限的单据。
        val failure = assertThrows(DocumentValidationException::class.java) {
            runtime.create(
                "work_order",
                JsonObject().put("subject", "装配工单").put("tasks", rows),
            )
        }

        // Then：在访问 DocumentStore 前按 Table 字段返回明确的行数限制错误。
        assertEquals("CHILD_ROW_LIMIT_EXCEEDED", failure.code)
        assertEquals("tasks", failure.field)
        assertEquals(0, store.createCalls)
    }

    // 场景：数据库表映射不允许包含 SQL 标识符注入内容
    @Test
    fun `非法数据库表映射应在元数据加载时被拒绝`() {
        // Given：DocType 元数据把表名设置为包含 SQL 语句的字符串。
        val invalid =
            JsonObject()
                .put("doctype", "Unsafe Document")
                .put("name", "unsafe_document")
                .put("table", "test.sample_document;drop_table")
                .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))

        // When：尝试注册该元数据。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：元数据注册阶段拒绝不安全标识符。
        assertTrue(failure.message!!.contains("table"))
    }

    // 场景：通用表单状态配置决定哪些已保存单据允许编辑
    @Test
    fun `通用 Runtime 只允许编辑处于指定状态的单据`() {
        // Given：普通 DocType 通过 views.form 声明状态字段和唯一可编辑状态。
        val metadata = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Status Rule Test")
                .put("table", "test.status_rule_test")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                    .add(JsonObject().put("name", "status").put("type", "Select").put("required", true).put("defaultValue", "Draft")
                        .put("options", JsonArray().add("Draft").add("Open").add("Closed").add("Cancelled"))))
                .put("views", JsonObject().put("form", JsonObject()
                    .put("statusField", "status")
                    .put("editableValues", JsonArray().add("Draft")))),
        )
        val id = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", id.toString())
                .put("version", 1L)
                .put("subject", "采购订单")
                .put("status", "Open")
        }
        val runtime = DocumentRuntime(metadata, store)

        // Then：Metadata Runtime 自动把 statusField 标记为只读。
        assertTrue(metadata.get("status_rule_test").field("status")!!.readOnly)

        // When：创建时尝试直接指定状态。
        val createFailure = assertThrows(DocumentValidationException::class.java) {
            runtime.create("status_rule_test", JsonObject().put("subject", "非法设置状态").put("status", "Open"))
        }

        // Then：新建状态只能来自 Metadata 默认值，不能由请求指定。
        assertEquals("READ_ONLY", createFailure.code)
        assertEquals(0, store.createCalls)

        // When：通过通用 API 修改处于“打开”状态的记录。
        val locked = assertThrows(CompletionException::class.java) {
            runtime.update(
                "status_rule_test",
                id.toString(),
                JsonObject().put("version", 1L).put("subject", "不允许修改").put("status", "Open"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：后端按通用 Metadata 规则拒绝修改，且没有调用 Store。
        assertEquals("DOCUMENT_NOT_EDITABLE", (locked.cause as DocumentValidationException).code)
        assertEquals(0, store.updateCalls)

        // Given 当前记录处于允许编辑的 Draft 状态。
        store.currentDocument = store.currentDocument!!.put("status", "Draft")

        // When：普通更新尝试同时把状态直接改为 Open。
        val transition = assertThrows(CompletionException::class.java) {
            runtime.update(
                "status_rule_test",
                id.toString(),
                JsonObject().put("version", 1L).put("subject", "不允许直接流转").put("status", "Open"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：状态字段只能由专用业务动作流转，普通更新不写入 Store。
        assertEquals("READ_ONLY", (transition.cause as DocumentValidationException).code)
        assertEquals(0, store.updateCalls)

        // When：当前状态仍为 Draft，用户只修改普通业务字段并保留原状态。
        val updated = runtime.update(
            "status_rule_test",
            id.toString(),
            JsonObject().put("version", 1L).put("subject", "允许修改"),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：允许保存，并由 Store 正常递增版本号。
        assertEquals("允许修改", updated?.getString("subject"))
        assertEquals("Draft", updated?.getString("status"))
        assertEquals(2L, updated?.getLong("version"))
        assertEquals(1, store.updateCalls)
    }

    // 场景：通用 Runtime 不允许请求修改元数据声明的只读字段
    @Test
    fun `通用 Runtime 应拒绝写入只读字段`() {
        // Given：定义一个包含只读编号字段的 DocType。
        val metadata =
            MetadataRegistry.from(
                JsonObject()
                    .put("doctype", "Asset")
                    .put("name", "asset")
                    .put("table", "ast.asset")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "asset_name").put("type", "Text").put("required", true))
                            .add(JsonObject().put("name", "asset_number").put("type", "Text").put("readOnly", true)),
                    ),
            )
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：请求创建时传入只读字段。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create(
                    "asset",
                    JsonObject().put("asset_name", "设备 A").put("asset_number", "AST-001"),
                )
            }

        // Then：Runtime 拒绝写入且 Store 未被调用。
        assertEquals("READ_ONLY", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：必填文本字段不能使用空白内容
    @Test
    fun `通用 Runtime 应拒绝空白必填字段`() {
        // Given：加载 Supplier 元数据并创建 Fake Store。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(MetadataRegistry.loadAll(), store, externalReferences = testExternalReferences())

        // When：供应商编码只有空格。
        val failure =
            assertThrows(CompletionException::class.java) {
                runtime.create(
                    "supplier",
                    JsonObject().put("supplier_code", "   ").put("supplier_name", "测试供应商"),
                ).toCompletionStage().toCompletableFuture().join()
            }

        // Then：必填校验拒绝空白值。
        assertEquals("REQUIRED", (failure.cause as DocumentValidationException).code)
        assertEquals(0, store.createCalls)
    }

    // 场景：同一个子 DocType 只能被一个父 Table 字段引用
    @Test
    fun `Registry 应拒绝多个父级同时引用同一个 Table target`() {
        // Given：两个父 DocType 都引用同一个子 DocType。
        val child =
            JsonObject()
                .put("doctype", "Order Line")
                .put("table", "pur.order_line")
                .put("fields", JsonArray().add(JsonObject().put("name", "description").put("type", "Text")))

        fun parent(
            doctype: String,
            name: String,
        ) = JsonObject()
                .put("doctype", doctype)
                .put("name", name)
                .put("table", "pur.$name")
                .put(
                    "fields",
                    JsonArray().add(
                        JsonObject()
                            .put("name", "lines")
                            .put("type", "Table")
                            .put("target", "order_line"),
                    ),
                )

        // When：加载包含多个父级引用的 Metadata。
        // Then：Registry 应拒绝该结构并抛出 MetadataException。
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(
                listOf(
                    parent("Order A", "order_a"),
                    parent("Order B", "order_b"),
                    child,
                ),
            )
        }
    }

    // 场景：结构化筛选必须按 Metadata 白名单校验字段和字段类型对应的操作符
    @Test
    fun `列表筛选应拒绝未声明字段和不匹配的操作符`() {
        // Given：加载采购订单元数据并创建通用 Runtime。
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            FakeDocumentStore(),
            externalReferences = testExternalReferences(),
        )
        // When：分别使用未声明字段和 Date 字段不支持的 contains 操作符查询。
        val unknownField = JsonObject()
            .put("type", "condition")
            .put("field", "unsafe_field")
            .put("operator", "eq")
            .put("value", "x")
        val invalidOperator = JsonObject()
            .put("type", "condition")
            .put("field", "order_date")
            .put("operator", "contains")
            .put("value", "2026")
        val unknownOperator = JsonObject()
            .put("type", "condition")
            .put("field", "order_date")
            .put("operator", "not_a_supported_operator")
            .put("value", "2026")

        // Then：Runtime 在调用 Store 前拒绝未声明字段、不兼容操作符和未知操作符。
        assertThrows(IllegalArgumentException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = unknownField))
        }
        assertThrows(IllegalArgumentException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = invalidOperator))
        }
        assertThrows(IllegalArgumentException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = unknownOperator))
        }
    }

    // 场景：结构化筛选值必须符合 Metadata 字段类型和格式
    @Test
    fun `列表筛选应拒绝字段类型不匹配和格式错误的值`() {
        // Given：使用采购订单 Metadata 和一个专用 Text 筛选字段创建通用 Runtime。
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            FakeDocumentStore(),
            externalReferences = testExternalReferences(),
        )
        val textRuntime = DocumentRuntime(
            MetadataRegistry.from(
                JsonObject()
                    .put("doctype", "Filter Value Probe")
                    .put("table", "test.filter_value_probe")
                    .put("fields", JsonArray().add(JsonObject().put("name", "subject").put("type", "Text"))),
            ),
            FakeDocumentStore(),
        )
        val invalidText = JsonObject()
            .put("type", "condition")
            .put("field", "subject")
            .put("operator", "eq")
            .put("value", JsonObject().put("unexpected", "object"))
        val invalidLink = JsonObject()
            .put("type", "condition")
            .put("field", "supplier")
            .put("operator", "eq")
            .put("value", "not-a-uuid")
        val invalidDate = JsonObject()
            .put("type", "condition")
            .put("field", "order_date")
            .put("operator", "eq")
            .put("value", "2026-99-99")
        val invalidSelectSet = JsonObject()
            .put("type", "condition")
            .put("field", "status")
            .put("operator", "in")
            .put("value", JsonArray().add("Open").add(42))

        // When：分别提交不符合 Text、Link、Date 和 Select 字段类型的筛选值。
        val textFailure = assertThrows(DocumentValidationException::class.java) {
            textRuntime.list("filter_value_probe", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = invalidText))
        }
        val linkFailure = assertThrows(DocumentValidationException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = invalidLink))
        }
        val dateFailure = assertThrows(DocumentValidationException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = invalidDate))
        }
        val selectFailure = assertThrows(DocumentValidationException::class.java) {
            runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = invalidSelectSet))
        }

        // Then：Runtime 在访问 Store 前返回明确的字段类型/格式校验错误。
        assertEquals("INVALID_FILTER_VALUE", textFailure.code)
        assertEquals("INVALID_ID", linkFailure.code)
        assertEquals("INVALID_DATE", dateFailure.code)
        assertEquals("INVALID_FILTER_VALUE", selectFailure.code)
    }

    // 场景：Fetch From 仅返回当前 Link Metadata 明确映射的字段，并支持子表同级 Link。
    @Test
    fun `Fetch From 应按 Metadata 安全读取主表和子表关联字段`() {
        // Given：采购单主表和明细各自声明 Supplier Link 到付款条件字段的映射。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier_name").put("type", "Text"))
                .add(JsonObject().put("name", "payment_terms").put("type", "Text"))
                .add(JsonObject().put("name", "internal_note").put("type", "Text")))
        val purchaseOrder = JsonObject()
            .put("doctype", "Fetch From Purchase Order")
            .put("table", "test.fetch_from_purchase_order")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "payment_terms").put("type", "Text")
                    .put("fetchFrom", JsonObject().put("linkField", "supplier").put("sourceField", "payment_terms")))
                .add(JsonObject().put("name", "remarks").put("type", "Text"))
                .add(JsonObject().put("name", "items").put("type", "Table").put("target", "fetch_from_item")))
        val item = JsonObject()
            .put("doctype", "Fetch From Item")
            .put("table", "test.fetch_from_item")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "payment_terms").put("type", "Text")
                    .put("fetchFrom", JsonObject().put("linkField", "supplier").put("sourceField", "payment_terms"))))
        val registry = MetadataRegistry.fromAll(listOf(purchaseOrder, item, supplier))
        val supplierId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", supplierId.toString())
                .put("payment_terms", "月结 30 天")
                .put("internal_note", "不允许通过 Fetch From 暴露")
        }
        val runtime = DocumentRuntime(registry, store, testExternalReferences())

        // When：分别通过主表字段和子表字段路径请求供应商映射值。
        val headerValues = runtime.fetchReferenceValues(
            "Supplier", supplierId.toString(), "Fetch From Purchase Order", "supplier",
        ).toCompletionStage().toCompletableFuture().join()
        val itemValues = runtime.fetchReferenceValues(
            "Supplier", supplierId.toString(), "Fetch From Purchase Order", "items.supplier",
        ).toCompletionStage().toCompletableFuture().join()

        // Then：返回值只包含 Metadata 明确映射的 payment_terms，不暴露档案的其他字段。
        assertEquals("月结 30 天", headerValues!!.getString("payment_terms"))
        assertEquals(setOf("payment_terms"), headerValues.fieldNames())
        assertEquals("月结 30 天", itemValues!!.getString("payment_terms"))
        assertEquals(setOf("payment_terms"), itemValues.fieldNames())
        // Then：不能把普通文本字段伪装成来源 Link，也不能越权请求其他字段组。
        assertThrows(IllegalArgumentException::class.java) {
            runtime.fetchReferenceValues("Supplier", supplierId.toString(), "Fetch From Purchase Order", "remarks")
        }
    }

    // 场景：Fetch From 元数据必须引用同一字段组的有效 Link 和兼容的目标字段。
    @Test
    fun `Fetch From 元数据应拒绝未知 Link 和不兼容来源字段`() {
        // Given：目标供应商有 Text 类型付款条件，采购单声明了未知 Link 和 Date 类型目标。
        val supplier = JsonObject()
            .put("doctype", "Supplier")
            .put("table", "test.supplier")
            .put("fields", JsonArray().add(JsonObject().put("name", "payment_terms").put("type", "Text")))
        val invalidLink = JsonObject()
            .put("doctype", "Invalid Fetch Link")
            .put("table", "test.invalid_fetch_link")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "payment_terms").put("type", "Text")
                    .put("fetchFrom", JsonObject().put("linkField", "missing_supplier").put("sourceField", "payment_terms"))))
        // When：注册引用未知 Link 字段的 Metadata。
        val linkFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(invalidLink, supplier))
        }
        // Then：Metadata 注册阶段拒绝未知 Link 字段。
        assertTrue(linkFailure.message!!.contains("fetchFrom.linkField"))

        // Given：目标字段类型与供应商付款条件不兼容。
        val incompatible = JsonObject()
            .put("doctype", "Incompatible Fetch Field")
            .put("table", "test.incompatible_fetch_field")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                .add(JsonObject().put("name", "delivery_date").put("type", "Date")
                    .put("fetchFrom", JsonObject().put("linkField", "supplier").put("sourceField", "payment_terms"))))
        // When：注册来源字段和目标字段类型不兼容的 Metadata。
        val typeFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(incompatible, supplier))
        }
        // Then：Metadata 注册阶段拒绝不兼容映射。
        assertTrue(typeFailure.message!!.contains("fetchFrom.sourceField"))
    }

    // 场景：Fetch From 服务端必须重复校验来源 Link 的动态筛选条件。
    @Test
    fun `Fetch From 应拒绝不符合动态 Link Filter 的来源记录`() {
        // Given：采购单供应商 Link 仅允许同地区供应商，并声明默认付款条件带出。
        val supplier = JsonObject()
            .put("doctype", "Fetch From Filter Supplier")
            .put("table", "test.fetch_from_filter_supplier")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "payment_terms").put("type", "Text"))
                .add(JsonObject().put("name", "region").put("type", "Text")))
        val purchaseOrder = JsonObject()
            .put("doctype", "Fetch From Filter Order")
            .put("table", "test.fetch_from_filter_order")
            .put("fields", JsonArray()
                .add(JsonObject().put("name", "supplier").put("type", "Link")
                    .put("target", "Fetch From Filter Supplier")
                    .put("filters", JsonObject().put("region", JsonObject().put("field", "region"))))
                .add(JsonObject().put("name", "region").put("type", "Text"))
                .add(JsonObject().put("name", "payment_terms").put("type", "Text")
                    .put("fetchFrom", JsonObject().put("linkField", "supplier").put("sourceField", "payment_terms"))))
        val registry = MetadataRegistry.fromAll(listOf(purchaseOrder, supplier))
        val supplierId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", supplierId.toString())
                .put("payment_terms", "月结 30 天")
                .put("region", "华东")
        }
        val runtime = DocumentRuntime(registry, store, testExternalReferences())

        // When：请求条件匹配的供应商带出值。
        val values = runtime.fetchReferenceValues(
            "Fetch From Filter Supplier",
            supplierId.toString(),
            "Fetch From Filter Order",
            "supplier",
            JsonObject().put("region", "华东"),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：只返回 Metadata 明确映射的字段。
        assertEquals("月结 30 天", values!!.getString("payment_terms"))
        assertEquals(setOf("payment_terms"), values.fieldNames())

        // When：使用不匹配的地区再次请求相同供应商。
        val mismatched = runtime.fetchReferenceValues(
            "Fetch From Filter Supplier",
            supplierId.toString(),
            "Fetch From Filter Order",
            "supplier",
            JsonObject().put("region", "华南"),
        )
        // Then：服务端拒绝返回不符合动态过滤条件的来源数据。
        assertThrows(java.util.concurrent.CompletionException::class.java) {
            mismatched.toCompletionStage().toCompletableFuture().join()
        }
    }

    private fun workOrderMetadata(): MetadataRegistry =
        MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "Work Order")
                    .put("name", "work_order")
                    .put("table", "mfg.work_order")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                            .add(
                                JsonObject()
                                    .put("name", "tasks")
                                    .put("type", "Table")
                                    .put("target", "work_order_task"),
                            ),
                    ),
                JsonObject()
                    .put("doctype", "Work Order Task")
                    .put("name", "work_order_task")
                    .put("table", "mfg.work_order_task")
                    .put(
                        "fields",
                        JsonArray().add(
                            JsonObject().put("name", "description").put("type", "Text").put("required", true),
                        ),
                    ),
            ),
        )

    private fun testExternalReferences(): ExternalReferenceRegistry =
        ExternalReferenceRegistry.of(
            listOf(
                object : ExternalReferenceProvider {
                    override val targets = setOf("Currency", "Unit")

                    override fun exists(
                        target: String,
                        id: UUID,
                        context: com.ztx.erp.runtime.RequestContext,
                    ): Future<Boolean> = Future.succeededFuture(true)
                },
            ),
        )

    private class FakeDocumentStore : DocumentStore {
        var createCalls = 0
        var updateCalls = 0
        var numberRule: DocumentNumberRule? = null
        var numberAvailable = true
        var nextNumberValue = 0
        var currentDocument: JsonObject? = null
        var deleteCalls = 0
        var deleteResult = true
        val existingIdsQueries = mutableListOf<Pair<String, Set<UUID>>>()
        val missingReferenceIds = mutableSetOf<Pair<String, UUID>>()
        val disabledDictionaryOptions = mutableSetOf<Pair<String, String>>()

        override fun isNumberAvailable(
            rule: DocumentNumberRule,
            value: String,
            excludeId: UUID?,
            context: RequestContext,
        ): Future<Boolean> = Future.succeededFuture(numberAvailable)

        override fun getNumberRule(doctype: String, context: RequestContext): Future<DocumentNumberRule?> =
            Future.succeededFuture(numberRule?.takeIf { it.doctype == doctype })

        override fun nextNumber(rule: DocumentNumberRule, context: RequestContext): Future<String> {
            nextNumberValue++
            val token = Regex("""[{]SEQ:([0-9]{1,2})[}]""").find(rule.pattern.orEmpty())
                ?: return Future.failedFuture("测试编号格式无效")
            return Future.succeededFuture("GCD-" + nextNumberValue.toString().padStart(token.groupValues[1].toInt(), '0'))
        }

        override fun exists(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Boolean> = Future.succeededFuture(true)

        override fun existingIds(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            ids: Set<UUID>,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Set<UUID>> {
            existingIdsQueries += doctype to ids
            val missing = ids.filterTo(mutableSetOf()) { id -> (doctype to id) in missingReferenceIds }
            return Future.succeededFuture(ids - missing)
        }

        override fun create(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> {
            createCalls++
            return Future.succeededFuture(data.copy().put("id", UUID.randomUUID().toString()).put("version", 1L))
        }

        override fun get(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> {
            if (doctype != "Option Dictionary") {
                val current = currentDocument
                return Future.succeededFuture(
                    current?.takeIf { it.getString("id") == id.toString() }?.copy(),
                )
            }
            val dictionaryCode = testDictionaries.entries.firstOrNull { dictionaryId(it.key) == id }?.key
                ?: return Future.succeededFuture(null)
            val items = JsonArray()
            testDictionaries.getValue(dictionaryCode).forEachIndexed { index, option ->
                items.add(
                    JsonObject()
                        .put("id", UUID.nameUUIDFromBytes("$dictionaryCode-$index".toByteArray()).toString())
                        .put("value", option.first)
                        .put("label", option.second)
                        .put("status", if ((dictionaryCode to option.first) in disabledDictionaryOptions) "Disabled" else "Active"),
                )
            }
            return Future.succeededFuture(
                JsonObject().put("id", id.toString()).put("version", 1L).put("dictionary_code", dictionaryCode).put("items", items),
            )
        }

        override fun delete(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            version: Long,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Boolean> {
            deleteCalls++
            return Future.succeededFuture(deleteResult)
        }

        override fun update(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            version: Long,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> {
            updateCalls++
            if (doctype == "Option Dictionary") {
                val dictionaryCode = testDictionaries.keys.firstOrNull { dictionaryId(it) == id }
                    ?: return Future.succeededFuture(null)
                return Future.succeededFuture(
                    data.copy()
                        .put("id", id.toString())
                        .put("dictionary_code", dictionaryCode)
                        .put("version", version + 1),
                )
            }
            val current = currentDocument
            if (current == null || current.getString("id") != id.toString() || current.getLong("version") != version) {
                return Future.succeededFuture(null)
            }
            val updated = current.copy().mergeIn(data).put("version", version + 1)
            currentDocument = updated
            return Future.succeededFuture(updated.copy())
        }

        override fun list(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            page: Int,
            pageSize: Int,
            query: com.ztx.erp.runtime.DocumentListQuery,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> {
            if (doctype == "Supplier") {
                val search = query.search.orEmpty()
                val supplier = currentDocument?.takeIf { document ->
                    val matchesSearch = search.isBlank() || listOf("supplier_name", "supplier_code").any { field ->
                        document.getValue(field)?.toString()?.contains(search, ignoreCase = true) == true
                    }
                    val conditions = query.filters?.getJsonArray("children") ?: JsonArray()
                    val matchesFilters = conditions.all { raw ->
                        val condition = raw as JsonObject
                        document.getValue(condition.getString("field"))?.toString() == condition.getValue("value")?.toString()
                    }
                    matchesSearch && matchesFilters
                }
                val items = JsonArray().apply { supplier?.let { add(it.copy()) } }
                return Future.succeededFuture(
                    JsonObject().put("items", items).put("total", items.size()).put("page", page).put("pageSize", pageSize),
                )
            }
            if (doctype != "Option Dictionary") {
                return Future.succeededFuture(
                    JsonObject().put("items", JsonArray()).put("page", page).put("pageSize", pageSize),
                )
            }
            val code = query.filters?.getJsonArray("children")?.getJsonObject(0)?.getString("value")
            val selected = testDictionaries.keys.filter { code == null || it == code }
            val items = JsonArray()
            selected.forEach { dictionaryCode ->
                items.add(
                    JsonObject()
                        .put("id", dictionaryId(dictionaryCode).toString())
                        .put("dictionary_code", dictionaryCode),
                )
            }
            return Future.succeededFuture(
                JsonObject().put("items", items).put("total", items.size()).put("page", page).put("pageSize", pageSize),
            )
        }

        private fun dictionaryId(code: String): UUID = UUID.nameUUIDFromBytes(code.toByteArray())

        private val testDictionaries = mapOf(
            "purchase_order_status" to listOf(
                "Draft" to "未审核",
                "Open" to "打开",
                "Closed" to "关闭",
                "Cancelled" to "取消",
            ),
            "work_order_status" to listOf(
                "Planned" to "计划中",
                "Released" to "已下达",
                "In Progress" to "进行中",
                "Completed" to "已完成",
                "Cancelled" to "已取消",
            ),
            "record_status" to listOf("Active" to "启用", "Disabled" to "停用"),
        )
    }
    // 场景：结构化快速搜索元数据应提取字段白名单，并兼容旧版数组配置
    @Test
    fun `结构化搜索元数据应提取字段白名单并兼容旧配置`() {
        // Given：一个声明默认字段和多个可搜索字段的普通 DocType。
        val structured = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Searchable")
                .put("name", "searchable")
                .put("table", "test.searchable")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "title").put("type", "Text"))
                    .add(JsonObject().put("name", "description").put("type", "Text")))
                .put("views", JsonObject().put("list", JsonObject()
                    .put("fields", JsonArray().add("title"))
                    .put("search", JsonObject()
                        .put("enabled", true)
                        .put("defaultField", "title")
                        .put("fields", JsonArray().add("title").add("description"))))),
        )
        // When：读取 Runtime 搜索配置，并解析旧版数组元数据。
        val definition = structured.get("Searchable")
        val legacy = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Legacy Search")
                .put("name", "legacy_search")
                .put("table", "test.legacy_search")
                .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))
                .put("views", JsonObject().put("list", JsonObject()
                    .put("fields", JsonArray().add("title"))
                    .put("search", JsonArray().add("title")))),
        ).get("Legacy Search")
        // Then：结构化白名单和默认字段准确保留，旧数组仍可解析。
        assertEquals(listOf("title", "description"), definition.searchFields)
        assertEquals("title", definition.defaultSearchField)
        assertEquals(listOf("title"), legacy.searchFields)
        assertEquals(null, legacy.defaultSearchField)
    }

    // 场景：默认搜索字段不在白名单中时元数据注册必须失败
    @Test
    fun `默认搜索字段不在白名单时应拒绝注册`() {
        // Given：默认字段 title 未包含在允许搜索字段中。
        val invalid = JsonObject()
            .put("doctype", "Invalid Search")
            .put("name", "invalid_search")
            .put("table", "test.invalid_search")
            .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))
            .put("views", JsonObject().put("list", JsonObject()
                .put("fields", JsonArray().add("title"))
                .put("search", JsonObject().put("defaultField", "missing").put("fields", JsonArray().add("title")))))
        // When：加载 defaultField 指向未声明字段的 Metadata。
        val failure = assertThrows(IllegalArgumentException::class.java) { MetadataRegistry.from(invalid) }
        // Then：错误消息应定位到 views.list.search.defaultField。
        assertTrue(failure.message!!.contains("views.list.search.defaultField"))
    }

    // 场景：每页条数为 0 时返回全部数据，同时保留普通分页的数量上限
    @Test
    fun `零页大小表示全部数据并保留分页上限`() {
        // Given：Document Runtime 使用普通采购订单元数据和测试存储。
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            FakeDocumentStore(),
            externalReferences = testExternalReferences(),
        )

        // When：以 pageSize=0 请求列表，且再尝试超出普通分页上限的页大小。
        val allRows = runtime.list("purchase_order", 1, 0, RequestContext.prototype())
            .toCompletionStage().toCompletableFuture().join()
        val failure = assertThrows(IllegalArgumentException::class.java) {
            runtime.list("purchase_order", 1, 101, RequestContext.prototype())
        }

        // Then：0 被保留为全部数据语义，普通页大小仍不能超过 100。
        assertEquals(0, allRows.getInteger("pageSize"))
        assertTrue(allRows.containsKey("items"))
        assertEquals("pageSize 必须为 0（全部数据）或 1 到 100 之间", failure.message)
    }

    // 场景：快速搜索字段由各 DocType Metadata 独立声明，并进入服务端筛选白名单
    @Test
    fun `快速搜索元数据应解析字段并允许对应结构化查询`() {
        // Given：采购订单 Metadata 声明供应商、日期和状态三个快速搜索字段。
        val definition = MetadataRegistry.loadAll().get("purchase_order")
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            FakeDocumentStore(),
            externalReferences = testExternalReferences(),
        )
        // When：对快速搜索字段构造 AND 条件并请求列表。
        val filters = JsonObject()
            .put("type", "group")
            .put("logic", "and")
            .put("children", JsonArray()
                .add(JsonObject().put("type", "condition").put("field", "supplier").put("operator", "eq").put("value", UUID.randomUUID().toString()))
                .add(JsonObject().put("type", "condition").put("field", "order_date").put("operator", "eq").put("value", "2026-12-12"))
                .add(JsonObject().put("type", "condition").put("field", "status").put("operator", "eq").put("value", "Draft")))
        runtime.list("purchase_order", 1, 20, RequestContext.prototype(), DocumentListQuery(filters = filters))
            .toCompletionStage().toCompletableFuture().join()

        // Then：字段顺序与 Metadata 声明一致，且三个字段均可通过 Runtime 白名单验证。
        assertEquals(listOf("supplier", "order_date", "status"), definition.quickFilterFields)
    }

    // 场景：快速搜索 Metadata 不允许引用未知字段
    @Test
    fun `快速搜索配置引用未知字段时应拒绝注册`() {
        // Given：quickFilters 指向不存在的字段。
        val invalid = JsonObject()
            .put("doctype", "Invalid Quick Filter")
            .put("name", "invalid_quick_filter")
            .put("table", "test.invalid_quick_filter")
            .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))
            .put("views", JsonObject().put("list", JsonObject()
                .put("fields", JsonArray().add("title"))
                .put("quickFilters", JsonArray().add("missing"))))
        // When：注册引用了未声明字段的快速筛选配置。
        val failure = assertThrows(IllegalArgumentException::class.java) { MetadataRegistry.from(invalid) }
        // Then：错误消息应定位到 views.list.quickFilters。
        assertTrue(failure.message!!.contains("views.list.quickFilters"))
    }


    // 场景：快速搜索元数据不允许重复声明同一个字段
    @Test
    fun `快速搜索字段重复声明时应拒绝注册`() {
        // Given：同一个字段在 quickFilters 中声明两次。
        val invalid = JsonObject()
            .put("doctype", "Duplicate Quick Filter")
            .put("name", "duplicate_quick_filter")
            .put("table", "test.duplicate_quick_filter")
            .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))
            .put("views", JsonObject().put("list", JsonObject()
                .put("fields", JsonArray().add("title"))
                .put("quickFilters", JsonArray().add("title").add("title"))))
        // When：注册重复声明同一字段的 quickFilters 配置。
        val failure = assertThrows(IllegalArgumentException::class.java) { MetadataRegistry.from(invalid) }
        // Then：Registry 拒绝重复配置并定位到 quickFilters。
        assertTrue(failure.message!!.contains("views.list.quickFilters"))
    }

    // 场景：不支持快速搜索的字段类型必须在元数据注册阶段拒绝
    @Test
    fun `Table 字段不能声明为快速搜索字段`() {
        // Given：父 DocType 将子表字段错误地声明为快速搜索字段。
        val parent = JsonObject()
            .put("doctype", "Unsupported Quick Filter")
            .put("name", "unsupported_quick_filter")
            .put("table", "test.unsupported_quick_filter")
            .put("fields", JsonArray().add(
                JsonObject().put("name", "lines").put("type", "Table").put("target", "unsupported_quick_filter_line"),
            ))
            .put("views", JsonObject().put("list", JsonObject()
                .put("quickFilters", JsonArray().add("lines"))))
        val child = JsonObject()
            .put("doctype", "Unsupported Quick Filter Line")
            .put("name", "line")
            .put("table", "test.unsupported_quick_filter_line")
            .put("fields", JsonArray().add(JsonObject().put("name", "description").put("type", "Text")))

        // When：注册将 Table 字段配置为快速搜索项的 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(parent, child))
        }
        // Then：注册被拒绝，并定位到字段类型错误与 quickFilters 配置。
        assertTrue(failure.message!!.contains("Table 字段不能用于快速搜索"))
        assertTrue(failure.message!!.contains("views.list.quickFilters"))
    }

    // 场景：快速筛选只声明字段名，字段标签由 Field Metadata 提供，宽度由 Runtime 自适应。
    @Test
    fun `快速搜索仅保存字段名不重复声明展示配置`() {
        // Given：字段自身声明中文标签，快速筛选只引用字段名。
        val registry = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Configured Quick Filter")
                .put("table", "test.configured_quick_filter")
                .put("fields", JsonArray().add(
                    JsonObject().put("name", "title").put("label", "标题").put("type", "Text"),
                ))
                .put("views", JsonObject().put("list", JsonObject()
                    .put("fields", JsonArray().add("title"))
                    .put("quickFilters", JsonArray().add("title")))),
        )
        // When：Runtime 读取用于前端渲染的原始 DocType 元数据。
        val quickFilter = registry.raw("Configured Quick Filter")
            .getJsonObject("views")
            .getJsonObject("list")
            .getJsonArray("quickFilters")
            .getString(0)
        // Then：配置只保留字段名，不再重复保存标签、占位符或宽度。
        assertEquals("title", quickFilter)
    }


    // 场景：业务编号候选唯一时自动推断；存在多个候选时不擅自选择。
    @Test
    fun `Registry 应只在唯一业务编号候选时推断 identifierField`() {
        // Given：供应商具有当前编码和历史编码，二者均为唯一文本字段。
        val fields = JsonArray()
            .add(JsonObject().put("name", "supplier_code").put("type", "Text").put("unique", true))
            .add(JsonObject().put("name", "legacy_code").put("type", "Text").put("unique", true))
        val ambiguous = JsonObject()
            .put("doctype", "Ambiguous Supplier")
            .put("table", "test.ambiguous_supplier")
            .put("fields", fields)

        // When：没有显式 identifierField 时加载元数据。
        val inferred = MetadataRegistry.from(ambiguous).get("ambiguous_supplier")

        // Then：多个候选不猜测；明确指定后才将指定字段作为当前记录入口。
        assertTrue(inferred.identifierField == null)
        val explicit = JsonObject()
            .put("doctype", "Ambiguous Supplier")
            .put("table", "test.ambiguous_supplier")
            .put("identifierField", "supplier_code")
            .put("fields", fields.copy())
        assertEquals("supplier_code", MetadataRegistry.from(explicit).get("ambiguous_supplier").identifierField)
    }

    // 场景：quickFilters 只允许字符串字段名，不接受重复 label / placeholder / width 的对象结构。
    @Test
    fun `Registry 应拒绝对象形式的快速筛选配置`() {
        // Given：旧格式对象尝试在 quickFilters 中重复声明展示信息。
        val invalid = JsonObject()
            .put("doctype", "Object Quick Filter")
            .put("table", "test.object_quick_filter")
            .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))
            .put("views", JsonObject().put("list", JsonObject()
                .put("fields", JsonArray().add("title"))
                .put("quickFilters", JsonArray().add(JsonObject()
                    .put("field", "title")
                    .put("label", "标题")
                    .put("placeholder", "输入标题")
                    .put("width", 240)))))

        // When：加载使用旧对象格式声明快速搜索项的 Metadata。
        val failure = assertThrows(IllegalArgumentException::class.java) { MetadataRegistry.from(invalid) }
        // Then：Registry 拒绝旧格式并明确指出字段类型要求。
        assertTrue(failure.message!!.contains("快速搜索项必须是字符串字段名"))
    }



    // 场景：部分更新应保留未提交的主表字段、子表字段和只读值
    @Test
    fun `部分更新应以数据库当前 Document 构造完整目标态`() {
        // Given：数据库已有主表字段和一条包含只读字段的子表行。
        val documentId = UUID.randomUUID()
        val lineId = UUID.randomUUID()
        val metadata = MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "Runtime Merge")
                    .put("table", "test.runtime_merge")
                    .put("fields", JsonArray()
                        .add(JsonObject().put("name", "subject").put("type", "Text"))
                        .add(JsonObject().put("name", "protected_value").put("type", "Text").put("readOnly", true))
                        .add(JsonObject().put("name", "lines").put("type", "Table").put("target", "runtime_merge_line"))),
                JsonObject()
                    .put("doctype", "Runtime Merge Line")
                    .put("table", "test.runtime_merge_line")
                    .put("fields", JsonArray()
                        .add(JsonObject().put("name", "description").put("type", "Text"))
                        .add(JsonObject().put("name", "protected_line_value").put("type", "Text").put("readOnly", true))),
            ),
        )
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", documentId.toString())
                .put("version", 4L)
                .put("subject", "原主题")
                .put("protected_value", "主表只读值")
                .put("lines", JsonArray().add(
                    JsonObject()
                        .put("id", lineId.toString())
                        .put("line_no", 1)
                        .put("description", "原明细")
                        .put("protected_line_value", "子表只读值"),
                ))
        }
        val runtime = DocumentRuntime(metadata, store)

        // When：只提交主题和明细描述，不提交任何只读字段。
        val updated = runtime.update(
            "runtime_merge",
            documentId.toString(),
            JsonObject()
                .put("version", 4L)
                .put("subject", "新主题")
                .put("lines", JsonArray().add(
                    JsonObject().put("id", lineId.toString()).put("description", "新明细"),
                )),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：未提交字段和只读字段保留原值，已有子表行身份不变。
        assertEquals("新主题", updated?.getString("subject"))
        assertEquals("主表只读值", updated?.getString("protected_value"))
        assertEquals(lineId.toString(), updated?.getJsonArray("lines")?.getJsonObject(0)?.getString("id"))
        assertEquals("新明细", updated?.getJsonArray("lines")?.getJsonObject(0)?.getString("description"))
        assertEquals("子表只读值", updated?.getJsonArray("lines")?.getJsonObject(0)?.getString("protected_line_value"))
    }

    // 场景：部分更新不能通过提交字段修改数据库中已有的只读字段
    @Test
    fun `部分更新应对照数据库原值拒绝修改只读字段`() {
        // Given：数据库已有只读字段值，当前文档版本为 2。
        val documentId = UUID.randomUUID()
        val metadata = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Runtime Read Only")
                .put("table", "test.runtime_read_only")
                .put("fields", JsonArray()
                    .add(JsonObject().put("name", "subject").put("type", "Text"))
                    .add(JsonObject().put("name", "protected_value").put("type", "Text").put("readOnly", true))),
        )
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", documentId.toString())
                .put("version", 2L)
                .put("subject", "原主题")
                .put("protected_value", "不可修改")
        }
        val runtime = DocumentRuntime(metadata, store)

        // When：请求同时修改普通字段和只读字段。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.update(
                "runtime_read_only",
                documentId.toString(),
                JsonObject()
                    .put("version", 2L)
                    .put("subject", "新主题")
                    .put("protected_value", "伪造值"),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：Runtime 在调用 Store 前拒绝修改只读字段。
        assertEquals("READ_ONLY", (failure.cause as DocumentValidationException).code)
        assertEquals(0, store.updateCalls)
    }

}