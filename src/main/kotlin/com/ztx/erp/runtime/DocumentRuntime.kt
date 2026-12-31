package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID

private const val MAX_CHILD_ROWS_PER_TABLE = 1_000

data class DocumentListQuery(
    val search: String? = null,
    val filterField: String? = null,
    val filterValue: String? = null,
    val sortField: String? = null,
    val sortDirection: String = "desc",
    val searchFields: List<String> = emptyList(),
    val filters: JsonObject? = null,
)

enum class FilterOperator(
    val token: String,
    val comparisonSymbol: String? = null,
) {
    EQ("eq", "="),
    NE("ne", "<>"),
    GT("gt", ">"),
    GTE("gte", ">="),
    LT("lt", "<"),
    LTE("lte", "<="),
    CONTAINS("contains"),
    STARTS_WITH("starts_with"),
    ENDS_WITH("ends_with"),
    IS_SET("is_set"),
    IS_NOT_SET("is_not_set"),
    IN("in");

    companion object {
        fun fromToken(token: String): FilterOperator? = entries.firstOrNull { it.token == token }

        fun allowedFor(fieldType: FieldType): Set<FilterOperator> =
            when (fieldType) {
                FieldType.TEXT -> setOf(EQ, NE, CONTAINS, STARTS_WITH, ENDS_WITH, IS_SET, IS_NOT_SET)
                FieldType.LINK -> setOf(EQ, NE, IS_SET, IS_NOT_SET)
                FieldType.SELECT -> setOf(EQ, NE, IN, IS_SET, IS_NOT_SET)
                FieldType.DATE, FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL ->
                    setOf(EQ, NE, GT, GTE, LT, LTE, IS_SET, IS_NOT_SET)
                FieldType.TABLE -> emptySet()
            }
    }
}

interface DocumentStore {
    fun getNumberRule(doctype: String, context: RequestContext): Future<DocumentNumberRule?>

    fun saveNumberRule(rule: DocumentNumberRule, context: RequestContext): Future<DocumentNumberRule> =
        Future.failedFuture("编号规则存储未实现")

    fun nextNumber(rule: DocumentNumberRule, context: RequestContext): Future<String> =
        Future.failedFuture("自动编号未实现")

    fun isNumberAvailable(
        rule: DocumentNumberRule,
        value: String,
        excludeId: UUID?,
        context: RequestContext,
    ): Future<Boolean>

    fun exists(
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean>

    fun existingIds(
        definition: DocumentDefinition,
        ids: Set<UUID>,
        context: RequestContext,
    ): Future<Set<UUID>> {
        var result: Future<Set<UUID>> = Future.succeededFuture(emptySet())
        ids.forEach { id ->
            result = result.compose { found ->
                exists(definition, id, context).map { exists ->
                    if (exists) found + id else found
                }
            }
        }
        return result
    }

    fun create(
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject>

    fun get(
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<JsonObject?>

    fun update(
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject?>

    fun delete(
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        context: RequestContext,
    ): Future<Boolean> = Future.failedFuture("删除操作未实现")

    /** Query-aware listing is mandatory so filters and search cannot be silently ignored by a store. */
    fun list(
        definition: DocumentDefinition,
        page: Int,
        pageSize: Int,
        query: DocumentListQuery,
        context: RequestContext,
    ): Future<JsonObject>

    fun getValue(
        definition: DocumentDefinition,
        id: UUID,
        field: String,
        context: RequestContext,
    ): Future<JsonObject?> =
        get(definition, id, context).map { document ->
            document?.let { JsonObject().put("field", field).put("value", it.getValue(field)) }
        }
}

class DocumentRuntime(
    private val metadata: MetadataRegistry,
    private val store: DocumentStore,
    private val externalReferences: ExternalReferenceRegistry = ExternalReferenceRegistry.empty(),
    private val behaviors: DocumentBehaviorRegistry = DocumentBehaviorRegistry.discover(metadata),
    private val expectedScope: DocumentScope = DocumentScope.TENANT,
) {
    private val dictionaryRuntime = DocumentDictionaryRuntime(metadata, store)

    fun scope(): DocumentScope = expectedScope

    fun invokeAction(
        doctype: String,
        action: String,
        input: JsonObject,
        context: RequestContext,
    ): Future<JsonObject> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.EXECUTE_ACTION, definition, action)
        return behaviors.invokeAction(
            definition.doctype,
            action,
            ApiContext(context, JsonObject(input.encode()), emptyMap(), emptyMap()),
        )
    }

    init {
        require(metadata.scope() == expectedScope) {
            "Document Runtime scope 不匹配：期望 $expectedScope，实际 ${metadata.scope()}"
        }
        val missingProviders = metadata.externalReferenceTargets() - externalReferences.targets()
        require(missingProviders.isEmpty()) {
            "缺少外部 Link 提供者：" + missingProviders.sorted().joinToString()
        }
    }

    fun create(
        doctype: String,
        input: JsonObject,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.CREATE, definition)
        val submittedData = JsonObject(input.encode())
        val data = JsonObject(input.encode())
        applyFieldDefaults(definition, data)

        // 先验证请求结构、字段类型和只读输入，避免业务钩子处理畸形数据。
        // 必填校验延后到钩子及自动编号完成后，允许服务端行为补齐派生字段。
        validateDocument(definition, data, creating = true, submittedData = submittedData, validateRequired = false)
        validateWritableFields(definition, submittedData, context, DocumentOperation.CREATE)
        val behaviorContext = DocumentContext(context)
        behaviors.beforeCreate(definition.doctype, data, behaviorContext)
        behaviors.validate(definition.doctype, data, behaviorContext)
        behaviors.beforeSave(definition.doctype, data, behaviorContext)
        applyCalculatedFields(definition, data)
        validateDocument(definition, data, creating = true, submittedData = submittedData, validateRequired = false)

        return store.getNumberRule(definition.doctype, context).compose { rule ->
            val numberField = rule?.takeIf { it.mode == "AUTO" }?.numberField
            val supplied = numberField?.let(submittedData::getValue)
            if (numberField != null && supplied != null && supplied.toString().isNotBlank()) {
                return@compose Future.failedFuture(
                    DocumentValidationException("自动编号由系统生成，不能由请求指定", numberField, "READ_ONLY"),
                )
            }
            if (numberField != null) data.put(numberField, "__PENDING_NUMBER__")

            val generated: Future<Void> = if (rule != null && rule.mode == "AUTO") {
                store.nextNumber(rule, context).map { number ->
                    data.put(rule.numberField, number)
                    null
                }
            } else {
                Future.succeededFuture()
            }
            generated.compose {
                // 编号与业务钩子均完成后执行最终必填校验，再验证关联和字典值。
                validateDocument(definition, data, creating = true, submittedData = submittedData)
                validateReferences(definition, data, context).compose {
                    dictionaryRuntime.validateValues(definition, data, context)
                }.compose {
                    if (rule == null) {
                        store.create(definition, data, context)
                    } else {
                        val numberValue = data.getValue(rule.numberField)?.toString().orEmpty()
                        store.isNumberAvailable(rule, numberValue, null, context).compose { available ->
                            if (!available) {
                                Future.failedFuture(
                                    DocumentValidationException(
                                        "编号已存在，请输入其他编号",
                                        rule.numberField,
                                        "DUPLICATE_NUMBER",
                                    ),
                                )
                            } else {
                                store.create(definition, data, context)
                            }
                        }
                    }
                }
            }
        }.map { document -> filterReadableFields(definition, document, context) }
    }

    fun get(
        doctype: String,
        id: String,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, definition)
        return store.get(definition, parseId(id), context).map { document ->
            document?.let { filterReadableFields(definition, it, context) }
        }
    }

    fun delete(
        doctype: String,
        id: String,
        version: Long,
        context: RequestContext = RequestContext.prototype(),
    ): Future<Boolean> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.DELETE, definition)
        if (version <= 0) {
            throw DocumentValidationException("删除文档需要有效版本号", "version", "VERSION_REQUIRED")
        }
        val documentId = parseId(id)
        return store.get(definition, documentId, context).compose { current ->
            when {
                current == null -> Future.succeededFuture(false)
                current.getLong("version") != version ->
                    Future.failedFuture(
                        DocumentValidationException("文档已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT"),
                    )
                else -> {
                    dictionaryRuntime.validateCanBeDeleted(definition, current)
                    store.delete(definition, documentId, version, context).map { deleted ->
                        if (!deleted) {
                            throw DocumentValidationException("文档版本冲突，请重新加载", "version", "VERSION_CONFLICT")
                        }
                        deleted
                    }
                }
            }
        }
    }

    fun getValue(
        doctype: String,
        id: String,
        field: String,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        if (definition.field(field) == null) {
            throw DocumentValidationException("未知字段：$field", field, "UNKNOWN_FIELD")
        }
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, definition)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ_FIELD, definition, field)
        return store.getValue(definition, parseId(id), field, context)
    }

    fun update(
        doctype: String,
        id: String,
        input: JsonObject,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.UPDATE, definition)
        val documentId = parseId(id)
        val version =
            input.getLong("version")
                ?: throw DocumentValidationException("缺少版本号", "version", "VERSION_REQUIRED")
        val submittedData = JsonObject(input.encode())
        val allowedInputFields = definition.fields.map { it.name }.toSet() + "version"
        val unknownInputField = submittedData.fieldNames().firstOrNull { it !in allowedInputFields }
        if (unknownInputField != null) {
            throw DocumentValidationException("未知字段：$unknownInputField", unknownInputField, "UNKNOWN_FIELD")
        }
        validateWritableFields(definition, submittedData, context, DocumentOperation.UPDATE)
        return store.getNumberRule(definition.doctype, context).compose { rule ->
            store.get(definition, documentId, context).compose { current ->
                when {
                    current == null -> Future.succeededFuture<JsonObject?>(null)
                    current.getLong("version") != version ->
                        Future.failedFuture(
                            DocumentValidationException("文档已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT"),
                        )
                    else -> {
                        // Runtime 以数据库当前值为基准，只覆盖请求明确提交的字段。
                        // 子表数组一旦提交即表示完整目标集合，未提交的子表保持原样。
                        val data = JsonObject().put("version", version)
                        definition.fields.forEach { field ->
                            if (field.type == FieldType.TABLE) {
                                val currentRows = childRowsForUpdate(definition, field, current.getJsonArray(field.name) ?: JsonArray())
                                if (!submittedData.containsKey(field.name)) {
                                    data.put(field.name, JsonArray(currentRows.encode()))
                                } else {
                                    val submittedRows = submittedData.getJsonArray(field.name)
                                        ?: throw DocumentValidationException("必须是明细数组", field.name, "INVALID_TYPE")
                                    val mergedRows = JsonArray()
                                    submittedRows.forEachIndexed { index, raw ->
                                        val submittedRow = raw as? JsonObject
                                            ?: throw DocumentValidationException("明细必须是对象", "${field.name}[$index]", "INVALID_LINE")
                                        val submittedId = submittedRow.getString("id")?.let { id ->
                                            parseId(id, "${field.name}[$index].id")
                                        }
                                        val existingRow = submittedId?.let { id ->
                                            currentRows.mapNotNull { it as? JsonObject }
                                                .firstOrNull { it.getString("id") == id.toString() }
                                                ?: throw DocumentValidationException(
                                                    "明细行不属于当前单据或已不存在",
                                                    "${field.name}[$index].id",
                                                    "INVALID_LINE_ID",
                                                )
                                        }
                                        val mergedRow = existingRow?.let { JsonObject(it.encode()) } ?: JsonObject()
                                        submittedRow.fieldNames().filter { it != "id" && it != "line_no" }.forEach { name ->
                                            mergedRow.put(name, submittedRow.getValue(name))
                                        }
                                        if (submittedId != null) mergedRow.put("id", submittedId.toString())
                                        mergedRow.put("line_no", index + 1)
                                        mergedRows.add(mergedRow)
                                    }
                                    data.put(field.name, mergedRows)
                                }
                            } else if (submittedData.containsKey(field.name)) {
                                data.put(field.name, submittedData.getValue(field.name))
                            } else if (current.containsKey(field.name)) {
                                data.put(field.name, current.getValue(field.name))
                            }
                        }
                        val statusField = definition.statusField
                        val currentStatus = statusField?.let { current.getValue(it)?.toString() }
                        if (statusField != null) {
                            if (currentStatus == null || currentStatus !in definition.editableValues) {
                                return@compose Future.failedFuture<JsonObject?>(
                                    DocumentValidationException("当前状态不允许编辑", statusField, "DOCUMENT_NOT_EDITABLE"),
                                )
                            }
                            if (submittedData.containsKey(statusField) &&
                                submittedData.getValue(statusField)?.toString() != currentStatus
                            ) {
                                return@compose Future.failedFuture<JsonObject?>(
                                    DocumentValidationException("状态不能通过普通编辑直接变更", statusField, "READ_ONLY"),
                                )
                            }
                            // 普通更新始终保留当前状态；状态流转由独立业务动作负责。
                            data.put(statusField, currentStatus)
                        }
                        val numberField = rule?.numberField
                        if (numberField != null) {
                            val currentNumber = current.getValue(numberField)
                            val submittedNumber = submittedData.getValue(numberField)
                            val changed = submittedData.containsKey(numberField) && submittedNumber != currentNumber
                            if (changed && !rule.allowEditAfterCreate) {
                                return@compose Future.failedFuture<JsonObject?>(
                                    DocumentValidationException("编号规则不允许修改已保存的编号", numberField, "NUMBER_LOCKED"),
                                )
                            }
                            if (!rule.allowEditAfterCreate || !submittedData.containsKey(numberField)) {
                                data.put(numberField, currentNumber)
                            }
                        }
                        dictionaryRuntime.validateOptionChanges(definition, current, data)
                        // 钩子运行前先拒绝未知字段、错误类型及非法子表结构；必填留到钩子之后。
                        validateDocument(
                            definition,
                            data,
                            creating = false,
                            submittedData = submittedData,
                            validateRequired = false,
                        )
                        val behaviorContext = DocumentContext(context)
                        behaviors.beforeUpdate(definition.doctype, data, current, behaviorContext)
                        behaviors.validate(definition.doctype, data, behaviorContext)
                        behaviors.beforeSave(definition.doctype, data, behaviorContext)
                        if (statusField != null) data.put(statusField, currentStatus)
                        if (numberField != null && (!rule!!.allowEditAfterCreate || !submittedData.containsKey(numberField))) {
                            data.put(numberField, current.getValue(numberField))
                        }
                        applyCalculatedFields(definition, data)
                        validateReadOnlyChanges(definition, current, submittedData)
                        validateDocument(definition, data, creating = false, submittedData = submittedData)
                        validateReferences(definition, data, context).compose {
                            dictionaryRuntime.validateValues(definition, data, context, current)
                        }.compose {
                            val persist = {
                                store.update(definition, documentId, version, data, context).compose { updated ->
                                    if (updated == null) {
                                        Future.failedFuture(
                                            DocumentValidationException("文档版本冲突，请重新加载", "version", "VERSION_CONFLICT"),
                                        )
                                    } else {
                                        Future.succeededFuture(updated)
                                    }
                                }
                            }
                            if (numberField == null || rule == null) {
                                persist()
                            } else {
                                store.isNumberAvailable(
                                    rule,
                                    data.getValue(numberField)?.toString().orEmpty(),
                                    documentId,
                                    context,
                                ).compose { available ->
                                    if (!available) {
                                        Future.failedFuture(
                                            DocumentValidationException(
                                                "编号已存在，请输入其他编号",
                                                numberField,
                                                "DUPLICATE_NUMBER",
                                            ),
                                        )
                                    } else {
                                        persist()
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }.map { document -> document?.let { filterReadableFields(definition, it, context) } }
    }

    fun list(
        doctype: String,
        page: Int,
        pageSize: Int,
        context: RequestContext = RequestContext.prototype(),
        query: DocumentListQuery = DocumentListQuery(),
    ): Future<JsonObject> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.LIST, definition)
        require(page >= 1) { "page 必须大于或等于 1" }
        require(pageSize in 0..100) { "pageSize 必须为 0（全部数据）或 1 到 100 之间" }
        require(query.search == null || query.search.length <= 100) { "search 最多允许 100 个字符" }
        require(query.filterValue == null || query.filterValue.length <= 100) { "filterValue 最多允许 100 个字符" }
        require(query.sortDirection.equals("asc", ignoreCase = true) || query.sortDirection.equals("desc", ignoreCase = true)) {
            "sortDirection 只能是 asc 或 desc"
        }
        val allowedFilterFields = (definition.filterFields + definition.quickFilterFields).toSet()
        val allowedSearchFields = definition.searchFields.toSet()
        val allowedSortFields = definition.sortFields.toSet()
        query.filterField?.let {
            require(it in allowedFilterFields) { "不允许筛选字段：$it" }
            DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ_FIELD, definition, it)
        }
        query.sortField?.let {
            require(it in allowedSortFields) { "不允许排序字段：$it" }
            DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ_FIELD, definition, it)
        }
        query.searchFields.forEach {
            require(it in allowedSearchFields) { "不允许搜索字段：$it" }
            DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ_FIELD, definition, it)
        }
        require((query.filters?.encode()?.length ?: 0) <= 8_000) { "筛选条件 JSON 不能超过 8000 个字符" }
        query.filters?.let {
            validateFilterNode(it, definition, 0, intArrayOf(0))
            collectFilterFields(it).forEach { field ->
                DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ_FIELD, definition, field)
            }
        }
        val requestedSearchFields = query.searchFields.ifEmpty { definition.searchFields }
        val effectiveSearchFields = requestedSearchFields.filter {
            DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, it)
        }
        val effectiveQuery = query.copy(searchFields = effectiveSearchFields)
        return store.list(definition, page, pageSize, effectiveQuery, context).map { result ->
            val filtered = result.copy()
            val items = JsonArray()
            result.getJsonArray("items", JsonArray()).forEach { value ->
                val document = value as? JsonObject ?: return@forEach
                items.add(filterReadableFields(definition, document, context))
            }
            filtered.put("items", items)
        }
    }

    private fun validateFilterValue(type: FieldType, field: String, value: Any) {
        when (type) {
            FieldType.TEXT, FieldType.SELECT -> {
                if (value !is String) {
                    throw DocumentValidationException("筛选值必须是字符串", field, "INVALID_FILTER_VALUE")
                }
            }
            FieldType.LINK -> {
                if (value !is String) {
                    throw DocumentValidationException("关联筛选值必须是 UUID 字符串", field, "INVALID_ID")
                }
                parseId(value, field)
            }
            FieldType.DATE -> {
                if (value !is String) {
                    throw DocumentValidationException("日期筛选值必须是 YYYY-MM-DD 字符串", field, "INVALID_DATE")
                }
                parseDate(value, field)
            }
            FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL -> parseDecimal(value, field)
            FieldType.TABLE -> throw IllegalArgumentException("Table 字段不能用于筛选")
        }
    }

    private fun validateFilterNode(
        node: JsonObject,
        definition: DocumentDefinition,
        depth: Int,
        count: IntArray,
    ) {
        require(depth <= 5) { "筛选条件嵌套不能超过 5 层" }
        count[0]++
        require(count[0] <= 50) { "筛选条件最多允许 50 个节点" }
        when (node.getString("type")) {
            "group" -> {
                val logic = node.getString("logic")?.lowercase() ?: "and"
                require(logic == "and" || logic == "or") { "条件组逻辑只能是 and 或 or" }
                val children = node.getJsonArray("children") ?: JsonArray()
                require(children.size() <= 20) { "单个条件组最多允许 20 个子节点" }
                children.forEach { child ->
                    val childNode = child as? JsonObject ?: throw IllegalArgumentException("筛选条件节点必须是对象")
                    validateFilterNode(childNode, definition, depth + 1, count)
                }
            }
            "condition" -> {
                val fieldName = node.getString("field") ?: throw IllegalArgumentException("筛选条件缺少字段")
                val allowed = (definition.filterFields + definition.quickFilterFields).toSet()
                require(fieldName in allowed) { "不允许筛选字段：$fieldName" }
                val field = definition.field(fieldName)
                val type = field?.type ?: FieldType.TEXT
                val operatorToken = node.getString("operator")
                    ?: throw IllegalArgumentException("筛选条件缺少操作符")
                val operator = FilterOperator.fromToken(operatorToken)
                    ?: throw IllegalArgumentException("不支持的筛选操作符：$operatorToken")
                require(operator in FilterOperator.allowedFor(type)) {
                    "字段 $fieldName 不支持操作符：$operatorToken"
                }
                if (operator != FilterOperator.IS_SET && operator != FilterOperator.IS_NOT_SET) {
                    val value = node.getValue("value")
                    require(value != null) { "筛选条件缺少值：$fieldName" }
                    when (operator) {
                        FilterOperator.IN -> {
                            val values = value as? JsonArray
                                ?: throw DocumentValidationException("in 操作符的值必须是数组", fieldName, "INVALID_FILTER_VALUE")
                            if (values.size() !in 1..50) {
                                throw DocumentValidationException("in 操作符需要 1 到 50 个值", fieldName, "INVALID_FILTER_VALUE")
                            }
                            values.forEach { item -> validateFilterValue(type, fieldName, item) }
                        }
                        else -> validateFilterValue(type, fieldName, value)
                    }
                }
            }
            else -> throw IllegalArgumentException("未知筛选条件节点类型")
        }
    }

    fun searchReferences(
        target: String,
        search: String,
        limit: Int,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonArray> = searchReferences(target, search, limit, null, null, JsonObject(), context)

    fun searchReferences(
        target: String,
        search: String,
        limit: Int,
        sourceDoctype: String?,
        sourceFieldPath: String?,
        sourceValues: JsonObject,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonArray> {
        require(search.length <= 100) { "关联搜索最多允许 100 个字符" }
        require(limit in 1..50) { "关联查询 limit 必须在 1 到 50 之间" }
        val definition = metadata.find(target)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, definition)
        if (definition == null) return externalReferences.search(target, search, limit, context)

        val linkField = when {
            sourceDoctype == null && sourceFieldPath == null -> {
                val configured = metadata.all().any { source ->
                    source.fields.any { it.type == FieldType.LINK && it.target == target && it.filters.isNotEmpty() } ||
                        source.children.any { child ->
                            child.fields.any { it.type == FieldType.LINK && it.target == target && it.filters.isNotEmpty() }
                        }
                }
                require(!configured) { "该关联目标启用了 Metadata 筛选，搜索必须提供来源字段上下文" }
                null
            }
            sourceDoctype.isNullOrBlank() || sourceFieldPath.isNullOrBlank() ->
                throw IllegalArgumentException("关联筛选必须同时提供来源 DocType 和字段")
            else -> {
                val source = metadata.get(sourceDoctype)
                val parts = sourceFieldPath.split(".")
                val field = when (parts.size) {
                    1 -> source.field(parts[0])
                    2 -> source.children.firstOrNull { it.name == parts[0] }?.fields?.firstOrNull { it.name == parts[1] }
                    else -> null
                } ?: throw IllegalArgumentException("未知关联来源字段：$sourceFieldPath")
                require(field.type == FieldType.LINK && field.target == target) { "关联来源字段与目标 DocType 不匹配" }
                field
            }
        }

        val filterTree = linkField?.filters?.takeIf { it.isNotEmpty() }?.let { filters ->
            val dynamicFields = filters.mapNotNull { it.sourceField }.toSet()
            require(sourceValues.fieldNames().all { it in dynamicFields }) { "关联筛选上下文包含未声明的来源字段" }
            val conditions = JsonArray()
            for (filter in filters) {
                val value = if (filter.sourceField != null) {
                    sourceValues.getValue(filter.sourceField)
                        ?.takeIf { it !is String || it.isNotBlank() }
                        ?: return Future.succeededFuture(JsonArray())
                } else {
                    filter.value
                }
                conditions.add(
                    JsonObject()
                        .put("type", "condition")
                        .put("field", filter.targetField)
                        .put("operator", "eq")
                        .put("value", value),
                )
            }
            JsonObject().put("type", "group").put("logic", "and").put("children", conditions)
        }

        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "id"
        val displayAllowed = DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, displayField)
        val identifierAllowed = definition.identifierField?.let {
            DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, it)
        } ?: false
        val searchFields = (listOf(displayField) + listOfNotNull(definition.identifierField) + definition.listFields).distinct()
            .filter { definition.field(it) != null }
            .filter { DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, it) }
        if (searchFields.isEmpty()) return Future.succeededFuture(JsonArray())
        return store.list(
            definition,
            1,
            limit,
            DocumentListQuery(search = search, searchFields = searchFields, filters = filterTree),
            context,
        ).map { result ->
            val options = JsonArray()
            result.getJsonArray("items").forEach { value ->
                val document = value as JsonObject
                val id = document.getString("id") ?: return@forEach
                val option = JsonObject()
                    .put("id", id)
                    .put("label", if (displayAllowed) document.getValue(displayField)?.toString() ?: id else id)
                if (identifierAllowed) {
                    definition.identifierField?.let { identifierField ->
                        document.getValue(identifierField)?.toString()
                            ?.takeIf { it.isNotBlank() }
                            ?.let { option.put("description", it) }
                    }
                }
                options.add(option)
            }
            options
        }
    }

    fun getReference(
        target: String,
        id: String,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.find(target)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, definition)
        if (definition == null) return externalReferences.getOption(target, parseId(id), context)
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "id"
        val displayAllowed = DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, displayField)
        val identifierAllowed = definition.identifierField?.let {
            DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, it)
        } ?: false
        return store.get(definition, parseId(id), context).map { document ->
            document?.let {
                val option = JsonObject()
                    .put("id", id)
                    .put("label", if (displayAllowed) it.getValue(displayField)?.toString() ?: id else id)
                if (identifierAllowed) {
                    definition.identifierField?.let { identifierField ->
                        it.getValue(identifierField)?.toString()
                            ?.takeIf { value -> value.isNotBlank() }
                            ?.let { value -> option.put("description", value) }
                    }
                }
                option
            }
        }
    }


    fun fetchReferenceValues(
        target: String,
        id: String,
        sourceDoctype: String,
        sourceFieldPath: String,
        sourceValues: JsonObject = JsonObject(),
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val source = metadata.get(sourceDoctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, source)
        val targetDefinition = metadata.find(target)
            ?: throw IllegalArgumentException("Fetch From 暂只支持内部 DocType 目标")
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.READ, targetDefinition)
        val parts = sourceFieldPath.split(".")
        val scopeFields = when (parts.size) {
            1 -> source.fields
            2 -> source.children.firstOrNull { it.name == parts[0] }?.fields
                ?: throw IllegalArgumentException("未知 Fetch From 子表字段组：" + parts[0])
            else -> throw IllegalArgumentException("Fetch From 来源字段路径无效：" + sourceFieldPath)
        }
        val linkField = scopeFields.firstOrNull { it.name == parts.last() }
            ?: throw IllegalArgumentException("未知 Fetch From 来源字段：" + sourceFieldPath)
        require(linkField.type == FieldType.LINK && linkField.target == target) {
            "Fetch From 来源字段与目标 DocType 不匹配"
        }
        val configuredFields = scopeFields.filter { it.fetchFrom?.linkField == linkField.name }
        require(configuredFields.isNotEmpty()) { "该 Link 字段没有声明 Fetch From 映射" }
        return store.get(targetDefinition, parseId(id), context).compose { sourceDocument ->
            if (sourceDocument == null) {
                Future.succeededFuture<JsonObject?>(null)
            } else {
                val configuredSourceFields = configuredFields.map { it.fetchFrom!!.sourceField }.distinct()
                (configuredSourceFields + linkField.filters.map { it.targetField }).distinct().forEach { field ->
                    DocumentPermissionEvaluator.require(
                        context,
                        expectedScope,
                        DocumentOperation.READ_FIELD,
                        targetDefinition,
                        field,
                    )
                }
                val mismatch = linkField.filters.firstOrNull { filter ->
                    val expected = filter.sourceField?.let(sourceValues::getValue) ?: filter.value
                    val targetField = targetDefinition.field(filter.targetField)
                    expected == null || targetField == null ||
                        (expected is String && expected.isBlank()) ||
                        !matchesFilter(targetField.type, sourceDocument.getValue(filter.targetField), expected)
                }
                if (mismatch != null) {
                    Future.failedFuture<JsonObject?>(
                        DocumentValidationException(
                            "关联记录不符合配置的筛选条件",
                            sourceFieldPath,
                            "INVALID_REFERENCE_FILTER",
                        ),
                    )
                } else {
                    Future.succeededFuture<JsonObject?>(
                        JsonObject().also { values ->
                            configuredFields.forEach { field ->
                                values.put(field.name, sourceDocument.getValue(field.fetchFrom!!.sourceField))
                            }
                        },
                    )
                }
            }
        }
    }

    fun listNumberRules(context: RequestContext = RequestContext.prototype()): Future<JsonArray> {
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.MANAGE_NUMBER_RULES)
        val result = JsonArray()
        var chain: Future<Void> = Future.succeededFuture()
        metadata.all().forEach { definition ->
            chain = chain.compose {
                store.getNumberRule(definition.doctype, context).map { rule ->
                    val numberFields = definition.fields
                        .filter { it.type == FieldType.TEXT && it.unique && it.required }
                        .map { JsonObject().put("name", it.name).put("label", it.label) }
                    result.add(
                        JsonObject()
                            .put("doctype", definition.name)
                            .put("label", metadata.raw(definition.name).getString("label") ?: definition.doctype)
                            .put("numberFields", JsonArray(numberFields))
                            .put("rule", rule?.toJson()),
                    )
                    null
                }
            }
        }
        return chain.map { result }
    }

    fun saveNumberRule(
        doctype: String,
        input: JsonObject,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject> {
        val definition = metadata.get(doctype)
        DocumentPermissionEvaluator.require(context, expectedScope, DocumentOperation.MANAGE_NUMBER_RULES, definition)
        val numberField = input.getString("numberField")?.trim().orEmpty()
        val field = definition.field(numberField)
            ?: throw DocumentValidationException("编号字段未在 Metadata 中声明", "numberField", "INVALID_NUMBER_FIELD")
        if (field.type != FieldType.TEXT || !field.required || !field.unique) {
            throw DocumentValidationException("编号字段必须是必填且唯一的 Text 字段", "numberField", "INVALID_NUMBER_FIELD")
        }
        val mode = input.getString("mode")?.uppercase() ?: "MANUAL"
        if (mode !in setOf("AUTO", "MANUAL")) {
            throw DocumentValidationException("编号方式只能是 AUTO 或 MANUAL", "mode", "INVALID_NUMBER_MODE")
        }
        val resetPeriod = input.getString("resetPeriod")?.uppercase() ?: "NEVER"
        if (resetPeriod !in setOf("NEVER", "YEARLY")) {
            throw DocumentValidationException("流水周期只能是 NEVER 或 YEARLY", "resetPeriod", "INVALID_RESET_PERIOD")
        }
        val pattern = input.getString("pattern")?.trim()?.takeIf { it.isNotEmpty() }
        if (mode == "AUTO") {
            val sequenceTokens = Regex("""[{]SEQ:([0-9]{1,2})[}]""").findAll(pattern.orEmpty()).toList()
            val sequenceWidth = sequenceTokens.singleOrNull()?.groupValues?.get(1)?.toIntOrNull()
            val hasYearToken = pattern.orEmpty().contains("{YY}")
            val literalPrefix = pattern.orEmpty()
                .replace("{YY}", "")
                .replace(sequenceTokens.singleOrNull()?.value.orEmpty(), "")
            if (sequenceTokens.size != 1 || sequenceWidth == null || sequenceWidth !in 1..12 ||
                literalPrefix.contains("{") || literalPrefix.contains("}") ||
                !literalPrefix.matches(Regex("[A-Za-z0-9_-]*")) ||
                pattern.orEmpty().indexOf("{YY}") != pattern.orEmpty().lastIndexOf("{YY}")
            ) {
                throw DocumentValidationException("自动编号格式应为固定前缀 + 可选 {YY} + 一个 {SEQ:位数}", "pattern", "INVALID_NUMBER_PATTERN")
            }
            if (resetPeriod == "YEARLY" && !hasYearToken) {
                throw DocumentValidationException("年度重置的编号格式必须包含 {YY}", "pattern", "INVALID_NUMBER_PATTERN")
            }
        } else if (pattern != null) {
            throw DocumentValidationException("手工编号不需要格式模板", "pattern", "INVALID_NUMBER_PATTERN")
        }
        val rule = DocumentNumberRule(
            doctype = definition.doctype,
            numberField = numberField,
            mode = mode,
            pattern = if (mode == "AUTO") pattern else null,
            resetPeriod = if (mode == "AUTO") resetPeriod else "NEVER",
            allowEditAfterCreate = input.getBoolean("allowEditAfterCreate") ?: false,
        )
        return store.saveNumberRule(rule, context).map { it.toJson() }
    }

    private fun validateWritableFields(
        definition: DocumentDefinition,
        submitted: JsonObject,
        context: RequestContext,
        documentOperation: DocumentOperation,
    ) {
        definition.fields.filter { submitted.containsKey(it.name) }.forEach fieldLoop@{ field ->
            DocumentPermissionEvaluator.requireFieldWrite(
                context,
                expectedScope,
                definition,
                field.name,
                documentOperation,
            )
            if (field.type == FieldType.TABLE) {
                val child = definition.children.firstOrNull { it.name == field.name } ?: return@fieldLoop
                submitted.getJsonArray(field.name)?.forEach rowLoop@{ rawRow ->
                    val row = rawRow as? JsonObject ?: return@rowLoop
                    child.fields.filter { row.containsKey(it.name) }.forEach { childField ->
                        DocumentPermissionEvaluator.requireFieldWrite(
                            context,
                            expectedScope,
                            definition,
                            field.name + "." + childField.name,
                            documentOperation,
                        )
                    }
                }
            }
        }
    }

    private fun filterReadableFields(
        definition: DocumentDefinition,
        document: JsonObject,
        context: RequestContext,
    ): JsonObject {
        val filtered = document.copy()
        definition.fields.forEach fieldLoop@{ field ->
            if (!DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, field.name)) {
                filtered.remove(field.name)
                return@fieldLoop
            }
            if (field.type == FieldType.TABLE) {
                val child = definition.children.firstOrNull { it.name == field.name } ?: return@fieldLoop
                val rows = filtered.getJsonArray(field.name) ?: return@fieldLoop
                val filteredRows = JsonArray()
                rows.forEach rowLoop@{ rawRow ->
                    val row = rawRow as? JsonObject ?: return@rowLoop
                    val filteredRow = row.copy()
                    child.fields.forEach { childField ->
                        val fieldPath = field.name + "." + childField.name
                        if (!DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, fieldPath)) {
                            filteredRow.remove(childField.name)
                        }
                    }
                    filteredRows.add(filteredRow)
                }
                filtered.put(field.name, filteredRows)
            } else if (!DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, field.name)) {
                filtered.remove(field.name)
            }
        }
        return filtered
    }

    private fun collectFilterFields(node: JsonObject): Set<String> {
        val fields = linkedSetOf<String>()
        if (node.getString("type") == "condition") {
            node.getString("field")?.let(fields::add)
        } else {
            node.getJsonArray("children")?.forEach { child ->
                (child as? JsonObject)?.let { fields += collectFilterFields(it) }
            }
        }
        return fields
    }

    /**
     * Apply Metadata defaults on the server as well as in FormView so API-created
     * documents receive the same initial values as user-created documents.
     * Explicitly supplied values (including null) are never overwritten.
     */
    private fun applyFieldDefaults(
        definition: DocumentDefinition,
        data: JsonObject,
    ) {
        fun applyFields(fields: List<FieldDefinition>, target: JsonObject, children: List<ChildDefinition>) {
            fields.forEach { field ->
                if (!target.containsKey(field.name) && field.defaultValue != null) {
                    target.put(field.name, field.defaultValue)
                }
                if (field.type == FieldType.TABLE) {
                    val child = children.firstOrNull { it.targetName == field.target } ?: return@forEach
                    val rows = target.getJsonArray(field.name) ?: return@forEach
                    rows.forEach rowLoop@{ rowValue ->
                        val row = rowValue as? JsonObject ?: return@rowLoop
                        applyFields(child.fields, row, emptyList())
                    }
                }
            }
        }
        applyFields(definition.fields, data, definition.children)
    }

    private fun validateReadOnlyChanges(
        definition: DocumentDefinition,
        current: JsonObject,
        submitted: JsonObject,
    ) {
        fun sameValue(left: Any?, right: Any?): Boolean =
            if (left is Number && right is Number) {
                runCatching {
                    BigDecimal(left.toString()).compareTo(BigDecimal(right.toString())) == 0
                }.getOrDefault(false)
            } else {
                left == right
            }

        // 只比较客户端实际提交的只读字段与数据库原值。
        // beforeUpdate / beforeSave 可以合法地重新计算只读派生值。
        definition.fields.filter { it.readOnly && it.type != FieldType.TABLE && submitted.containsKey(it.name) }
            .forEach { field ->
                if (!sameValue(current.getValue(field.name), submitted.getValue(field.name))) {
                    throw DocumentValidationException("字段只读，不能由请求修改", field.name, "READ_ONLY")
                }
            }
        definition.children.forEach { child ->
            val tableField = definition.fields.firstOrNull { it.type == FieldType.TABLE && it.target == child.targetName }
                ?: return@forEach
            val oldRows = current.getJsonArray(tableField.name) ?: JsonArray()
            val submittedRows = submitted.getJsonArray(tableField.name) ?: return@forEach
            val oldById = oldRows.mapNotNull { it as? JsonObject }.associateBy { it.getString("id") }
            submittedRows.forEachIndexed { index, raw ->
                val submittedRow = raw as? JsonObject ?: return@forEachIndexed
                val old = submittedRow.getString("id")?.let(oldById::get)
                child.fields.filter { it.readOnly && submittedRow.containsKey(it.name) }.forEach { field ->
                    // 新增明细的只读字段由服务端行为或 Runtime 计算，不接受客户端提供。
                    val changed = old == null ||
                        !sameValue(old.getValue(field.name), submittedRow.getValue(field.name))
                    if (changed) {
                        throw DocumentValidationException(
                            "明细字段只读，不能由请求修改",
                            "${tableField.name}[$index].${field.name}",
                            "READ_ONLY",
                        )
                    }
                }
            }
        }
    }

    private fun childRowsForUpdate(
        definition: DocumentDefinition,
        tableField: FieldDefinition,
        sourceRows: JsonArray,
    ): JsonArray {
        val child = definition.children.firstOrNull { it.targetName == tableField.target }
            ?: return JsonArray(sourceRows.encode())
        val displayFields = child.fields
            .filter { field ->
                field.type == FieldType.LINK && metadata.find(field.target.orEmpty())?.displayField != null
            }
            .map { it.name + "_display" }
            .filterNot { name -> child.fields.any { it.name == name } }
        if (displayFields.isEmpty()) return JsonArray(sourceRows.encode())

        return JsonArray(sourceRows.encode()).also { rows ->
            rows.forEach { raw ->
                val row = raw as? JsonObject ?: return@forEach
                displayFields.forEach(row::remove)
            }
        }
    }

    private fun validateDocument(
        definition: DocumentDefinition,
        data: JsonObject,
        creating: Boolean,
        submittedData: JsonObject = data,
        validateRequired: Boolean = true,
    ) {
        val allowed = definition.fields.map { it.name }.toSet() + if (creating) emptySet() else setOf("version")
        val unknown = data.fieldNames().firstOrNull { it !in allowed }
        if (unknown != null) {
            throw DocumentValidationException("未知字段：$unknown", unknown, "UNKNOWN_FIELD")
        }
        validateFields(definition.fields, data, "", definition.children, submittedData, creating, validateRequired)
        if (creating && data.containsKey("version")) {
            throw DocumentValidationException("新建文档的版本由 Runtime 设置", "version", "READ_ONLY")
        }
    }

    private fun validateFields(
        fields: List<FieldDefinition>,
        data: JsonObject,
        location: String,
        children: List<ChildDefinition>,
        submittedData: JsonObject = data,
        creating: Boolean = false,
        validateRequired: Boolean = true,
    ) {
        val childrenByTarget = children.associateBy { it.targetName }
        fields.forEach { field ->
            val fieldPath = if (location.isBlank()) field.name else location + "." + field.name
            if (field.readOnly && creating && submittedData.containsKey(field.name)) {
                throw DocumentValidationException("字段只读，不能由请求修改", fieldPath, "READ_ONLY")
            }
            val value = data.getValue(field.name)
            if (value == null || (value is String && value.isBlank())) {
                if (field.required && validateRequired) {
                    throw DocumentValidationException(field.label + "不能为空", fieldPath, "REQUIRED")
                }
                return@forEach
            }
            when (field.type) {
                FieldType.TEXT ->
                    if (value !is String) {
                        throw DocumentValidationException("必须是文本", fieldPath, "INVALID_TYPE")
                    }
                FieldType.SELECT ->
                    if (field.dictionary.isNullOrBlank() && value.toString() !in field.options) {
                        throw DocumentValidationException("字段值不在允许选项内", fieldPath, "INVALID_OPTION")
                    }
                FieldType.LINK -> parseId(value.toString(), fieldPath)
                FieldType.DATE -> parseDate(value.toString(), fieldPath)
                FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL ->
                    data.put(field.name, parseDecimal(value, fieldPath, field.numericPrecision))
                FieldType.TABLE -> {
                    val rows =
                        value as? JsonArray
                            ?: throw DocumentValidationException("必须是明细数组", fieldPath, "INVALID_TYPE")
                    val child =
                        childrenByTarget[field.target]
                            ?: throw DocumentValidationException("子表定义不存在", fieldPath, "UNKNOWN_CHILD")
                    if (field.required && validateRequired && rows.isEmpty()) {
                        throw DocumentValidationException("至少需要一条明细", fieldPath, "REQUIRED")
                    }
                    if (rows.size() > MAX_CHILD_ROWS_PER_TABLE) {
                        throw DocumentValidationException(
                            "单个子表最多允许 $MAX_CHILD_ROWS_PER_TABLE 行明细",
                            fieldPath,
                            "CHILD_ROW_LIMIT_EXCEEDED",
                        )
                    }
                    val lineIds = rows.mapNotNull { (it as? JsonObject)?.getString("id") }
                    if (lineIds.size != lineIds.toSet().size) {
                        throw DocumentValidationException("明细 ID 重复", fieldPath, "DUPLICATE_LINE_ID")
                    }
                    val submittedRows = submittedData.getJsonArray(field.name)
                    rows.forEachIndexed { index, rowValue ->
                        val row =
                            rowValue as? JsonObject
                                ?: throw DocumentValidationException("明细必须是对象", "$fieldPath[$index]", "INVALID_LINE")
                        val allowed = child.fields.map { it.name }.toSet() + setOf("id", "line_no", "created_at")
                        val unknown = row.fieldNames().firstOrNull { it !in allowed }
                        if (unknown != null) {
                            throw DocumentValidationException(
                                "未知明细字段：$unknown",
                                "$fieldPath[$index].$unknown",
                                "UNKNOWN_FIELD",
                            )
                        }
                        row.getString("id")?.let { parseId(it, "$fieldPath[$index].id") }
                        validateFields(
                            child.fields,
                            row,
                            "$fieldPath[$index]",
                            emptyList(),
                            submittedRows?.getJsonObject(index) ?: JsonObject(),
                            creating,
                            validateRequired,
                        )
                    }
                }
            }
        }
    }

    private fun applyCalculatedFields(definition: DocumentDefinition, data: JsonObject) {
        applyMultiplicationCalculations(definition.fields, data, "")
        definition.children.forEach { child ->
            val rows = data.getJsonArray(child.name) ?: return@forEach
            rows.forEachIndexed { index, value ->
                val row = value as? JsonObject ?: return@forEachIndexed
                applyMultiplicationCalculations(child.fields, row, "${child.name}[$index]")
            }
        }
        definition.fields.forEach { field ->
            val calculation = field.calculation ?: return@forEach
            if (calculation.operation != FieldCalculationOperation.SUM) return@forEach
            val tableName = calculation.table!!
            val tableField = definition.field(tableName)!!
            val child = definition.child(tableField.target!!)!!
            val sourceField = child.fields.first { it.name == calculation.field }
            var total = BigDecimal.ZERO
            data.getJsonArray(tableName, JsonArray()).forEachIndexed { index, value ->
                val row = value as? JsonObject ?: return@forEachIndexed
                val raw = row.getValue(sourceField.name)
                if (raw != null && !(raw is String && raw.isBlank())) {
                    total = total.add(parseDecimal(raw, "$tableName[$index].${sourceField.name}", sourceField.numericPrecision))
                }
            }
            data.put(field.name, total.setScale(calculation.precision, calculation.roundingMode.javaRoundingMode))
        }
    }

    private fun applyMultiplicationCalculations(fields: List<FieldDefinition>, values: JsonObject, location: String) {
        fields.forEach { field ->
            val calculation = field.calculation ?: return@forEach
            if (calculation.operation != FieldCalculationOperation.MULTIPLY) return@forEach
            var product = BigDecimal.ONE
            calculation.fields.forEach { sourceName ->
                val sourceField = fields.first { it.name == sourceName }
                val raw = values.getValue(sourceName)
                val factor = if (raw == null || (raw is String && raw.isBlank())) {
                    BigDecimal.ZERO
                } else {
                    val fieldPath = if (location.isBlank()) sourceName else "$location.$sourceName"
                    parseDecimal(raw, fieldPath, sourceField.numericPrecision)
                }
                product = product.multiply(factor)
            }
            values.put(field.name, product.setScale(calculation.precision, calculation.roundingMode.javaRoundingMode))
        }
    }

    private fun validateReferences(
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<Void> {
        data class Reference(
            val field: FieldDefinition,
            val id: UUID,
            val sourceValues: JsonObject,
            val fieldPath: String,
            val target: DocumentDefinition?,
        )

        val references = mutableListOf<Reference>()

        fun collectReference(
            field: FieldDefinition,
            value: Any?,
            sourceValues: JsonObject,
            fieldPath: String,
        ) {
            val targetName = field.target
            if (targetName.isNullOrBlank() || value == null) return
            references += Reference(
                field,
                parseId(value.toString(), fieldPath),
                sourceValues,
                fieldPath,
                metadata.find(targetName),
            )
        }

        definition.fields.filter { it.type == FieldType.LINK }.forEach { field ->
            collectReference(field, data.getValue(field.name), data, field.name)
        }
        definition.children.forEach { child ->
            val rows = data.getJsonArray(child.name) ?: return@forEach
            rows.forEachIndexed { index, value ->
                val row = value as JsonObject
                child.fields.filter { it.type == FieldType.LINK }.forEach { field ->
                    collectReference(field, row.getValue(field.name), row, "${child.name}[$index].${field.name}")
                }
            }
        }

        val internalReferences = references.filter { it.target != null && it.field.filters.isEmpty() }
        val groupedIds = internalReferences.groupBy { it.target!!.doctype }
        var batchValidation: Future<Map<String, Set<UUID>>> = Future.succeededFuture(emptyMap())
        groupedIds.forEach { (doctype, grouped) ->
            val target = grouped.first().target!!
            val ids = grouped.map { it.id }.toSet()
            batchValidation = batchValidation.compose { foundByType ->
                store.existingIds(target, ids, context).map { found ->
                    foundByType + (doctype to found)
                }
            }
        }

        return batchValidation.compose { foundByType ->
            var validation: Future<Void> = Future.succeededFuture()
            references.forEach { reference ->
                validation = validation.compose {
                    val targetName = reference.field.target!!
                    val target = reference.target
                    when {
                        target == null -> externalReferences.exists(targetName, reference.id, context).compose { found ->
                            if (found) {
                                Future.succeededFuture<Void>()
                            } else {
                                Future.failedFuture<Void>(
                                    DocumentValidationException("关联记录不存在", reference.fieldPath, "INVALID_REFERENCE"),
                                )
                            }
                        }
                        reference.field.filters.isEmpty() -> {
                            if (reference.id in foundByType[target.doctype].orEmpty()) {
                                Future.succeededFuture<Void>()
                            } else {
                                Future.failedFuture<Void>(
                                    DocumentValidationException("关联记录不存在", reference.fieldPath, "INVALID_REFERENCE"),
                                )
                            }
                        }
                        else -> store.get(target, reference.id, context).compose { document ->
                            if (document == null) {
                                Future.failedFuture<Void>(
                                    DocumentValidationException("关联记录不存在", reference.fieldPath, "INVALID_REFERENCE"),
                                )
                            } else {
                                val mismatch = reference.field.filters.firstOrNull { filter ->
                                    val expected = filter.sourceField?.let(reference.sourceValues::getValue) ?: filter.value
                                    val targetField = target.field(filter.targetField)
                                    expected == null || targetField == null ||
                                        (expected is String && expected.isBlank()) ||
                                        !matchesFilter(targetField.type, document.getValue(filter.targetField), expected)
                                }
                                if (mismatch == null) {
                                    Future.succeededFuture<Void>()
                                } else {
                                    Future.failedFuture<Void>(
                                        DocumentValidationException(
                                            "关联记录不符合配置的筛选条件",
                                            reference.fieldPath,
                                            "INVALID_REFERENCE_FILTER",
                                        ),
                                    )
                                }
                            }
                        }
                    }
                }
            }
            validation
        }
    }
    private fun matchesFilter(type: FieldType, actual: Any?, expected: Any?): Boolean {
        if (actual == null || expected == null) return false
        return when (type) {
            FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL -> try {
                BigDecimal(actual.toString()).compareTo(BigDecimal(expected.toString())) == 0
            } catch (_: Exception) {
                false
            }
            FieldType.LINK -> actual.toString().equals(expected.toString(), ignoreCase = true)
            else -> actual.toString() == expected.toString()
        }
    }

    private fun parseDecimal(
        value: Any?,
        field: String,
        precision: Int = 6,
    ): BigDecimal =
        try {
            BigDecimal(value.toString()).setScale(precision, java.math.RoundingMode.HALF_UP)
        } catch (_: Exception) {
            throw DocumentValidationException("必须是有效数值", field, "INVALID_NUMBER")
        }

    private fun parseId(
        value: String,
        field: String = "id",
    ): UUID =
        try {
            UUID.fromString(value)
        } catch (_: Exception) {
            throw DocumentValidationException("必须是有效 UUID", field, "INVALID_ID")
        }

    private fun parseDate(
        value: String,
        field: String,
    ) {
        try {
            LocalDate.parse(value)
        } catch (_: Exception) {
            throw DocumentValidationException("日期格式必须为 YYYY-MM-DD", field, "INVALID_DATE")
        }
    }
}

class DocumentValidationException(
    message: String,
    val field: String,
    val code: String,
) : IllegalArgumentException(message)
