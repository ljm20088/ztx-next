package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID

data class DocumentListQuery(
    val search: String? = null,
    val filterField: String? = null,
    val filterValue: String? = null,
    val sortField: String? = null,
    val sortDirection: String = "desc",
    val searchFields: List<String> = emptyList(),
    val filters: JsonObject? = null,
)

interface DocumentStore {
    fun exists(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<Boolean>

    fun create(
        doctype: String,
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject>

    fun get(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        context: RequestContext,
    ): Future<JsonObject?>

    fun update(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        data: JsonObject,
        context: RequestContext,
    ): Future<JsonObject?>

    fun list(
        doctype: String,
        definition: DocumentDefinition,
        page: Int,
        pageSize: Int,
        context: RequestContext,
    ): Future<JsonObject>

    fun list(
        doctype: String,
        definition: DocumentDefinition,
        page: Int,
        pageSize: Int,
        query: DocumentListQuery,
        context: RequestContext,
    ): Future<JsonObject> = list(doctype, definition, page, pageSize, context)

    fun getValue(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        field: String,
        context: RequestContext,
    ): Future<JsonObject?> =
        get(doctype, definition, id, context).map { document ->
            document?.let { JsonObject().put("field", field).put("value", it.getValue(field)) }
        }
}

class DocumentRuntime(
    private val metadata: MetadataRegistry,
    private val store: DocumentStore,
    private val externalReferences: ExternalReferenceRegistry = ExternalReferenceRegistry.empty(),
    private val behaviors: DocumentBehaviorRegistry = DocumentBehaviorRegistry.discover(metadata),
) {
    init {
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
        val submittedData = JsonObject(input.encode())
        val data = JsonObject(input.encode())
        val behaviorContext = DocumentContext(context)
        behaviors.beforeCreate(definition.doctype, data, behaviorContext)
        behaviors.validate(definition.doctype, data, behaviorContext)
        behaviors.beforeSave(definition.doctype, data, behaviorContext)
        assignGeneratedCode(definition, data)
        validateDocument(definition, data, creating = true, submittedData = submittedData)
        return validateReferences(definition, data, context).compose {
            store.create(definition.doctype, definition, data, context)
        }
    }

    fun get(
        doctype: String,
        id: String,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        return store.get(definition.doctype, definition, parseId(id), context)
    }

    fun getValue(
        doctype: String,
        id: String,
        field: String,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        if (definition.field(field) == null && field != "code") {
            throw DocumentValidationException("未知字段：$field", field, "UNKNOWN_FIELD")
        }
        return store.getValue(definition.doctype, definition, parseId(id), field, context)
    }

    fun update(
        doctype: String,
        id: String,
        input: JsonObject,
        context: RequestContext = RequestContext.prototype(),
    ): Future<JsonObject?> {
        val definition = metadata.get(doctype)
        val documentId = parseId(id)
        val version =
            input.getLong("version")
                ?: throw DocumentValidationException("缺少版本号", "version", "VERSION_REQUIRED")
        val submittedData = JsonObject(input.encode())
        val data = JsonObject(input.encode())
        return store.get(definition.doctype, definition, documentId, context).compose { current ->
            when {
                current == null -> Future.succeededFuture<JsonObject?>(null)
                current.getLong("version") != version ->
                    Future.failedFuture(
                        DocumentValidationException("文档已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT"),
                    )
                else -> {
                    val generatedCode = definition.field("code")?.takeIf { it.autoGenerate }
                    if (generatedCode != null) data.put("code", current.getString("code"))
                    val behaviorContext = DocumentContext(context)
                    behaviors.beforeUpdate(definition.doctype, data, current, behaviorContext)
                    behaviors.validate(definition.doctype, data, behaviorContext)
                    behaviors.beforeSave(definition.doctype, data, behaviorContext)
                    if (generatedCode != null) data.put("code", current.getString("code"))
                    validateDocument(definition, data, creating = false, submittedData = submittedData)
                    validateReferences(definition, data, context).compose {
                        store.update(definition.doctype, definition, documentId, version, data, context).compose { updated ->
                            if (updated == null) {
                                Future.failedFuture(
                                    DocumentValidationException("文档版本冲突，请重新加载", "version", "VERSION_CONFLICT"),
                                )
                            } else {
                                Future.succeededFuture(updated)
                            }
                        }
                    }
                }
            }
        }
    }

    fun list(
        doctype: String,
        page: Int,
        pageSize: Int,
        context: RequestContext = RequestContext.prototype(),
        query: DocumentListQuery = DocumentListQuery(),
    ): Future<JsonObject> {
        require(page >= 1) { "page 必须大于或等于 1" }
        require(pageSize in 1..100) { "pageSize 必须在 1 到 100 之间" }
        require(query.search == null || query.search.length <= 100) { "search 最多允许 100 个字符" }
        require(query.filterValue == null || query.filterValue.length <= 100) { "filterValue 最多允许 100 个字符" }
        require(query.sortDirection.equals("asc", ignoreCase = true) || query.sortDirection.equals("desc", ignoreCase = true)) {
            "sortDirection 只能是 asc 或 desc"
        }
        val definition = metadata.get(doctype)
        val allowedFilterFields = (definition.filterFields + definition.quickFilterFields).toSet()
        val allowedSearchFields = definition.searchFields.toSet()
        val allowedSortFields = definition.sortFields.toSet()
        query.filterField?.let { require(it in allowedFilterFields) { "不允许筛选字段：$it" } }
        query.sortField?.let { require(it in allowedSortFields) { "不允许排序字段：$it" } }
        query.searchFields.forEach { require(it in allowedSearchFields) { "不允许搜索字段：$it" } }
        require((query.filters?.encode()?.length ?: 0) <= 8_000) { "筛选条件 JSON 不能超过 8000 个字符" }
        query.filters?.let { validateFilterNode(it, definition, 0, intArrayOf(0)) }
        val effectiveQuery =
            if (query.searchFields.isEmpty() && definition.searchFields.isNotEmpty()) {
                query.copy(searchFields = definition.searchFields)
            } else {
                query
            }
        return store.list(definition.doctype, definition, page, pageSize, effectiveQuery, context)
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
                val type = field?.type ?: "Text"
                val operator = node.getString("operator") ?: throw IllegalArgumentException("筛选条件缺少操作符")
                val allowedOperators = when (type) {
                    "Text" -> setOf("eq", "ne", "contains", "starts_with", "ends_with", "is_set", "is_not_set")
                    "Link" -> setOf("eq", "ne", "is_set", "is_not_set")
                    "Select" -> setOf("eq", "ne", "in", "is_set", "is_not_set")
                    "Date", "Money", "Quantity", "Decimal" -> setOf("eq", "ne", "gt", "gte", "lt", "lte", "is_set", "is_not_set")
                    else -> emptySet()
                }
                require(operator in allowedOperators) { "字段 $fieldName 不支持操作符：$operator" }
                if (operator != "is_set" && operator != "is_not_set") {
                    val value = node.getValue("value")
                    require(value != null) { "筛选条件缺少值：$fieldName" }
                    when (operator) {
                        "in" -> {
                            val values = value as? JsonArray ?: throw IllegalArgumentException("in 操作符的值必须是数组")
                            require(values.size() in 1..50) { "in 操作符需要 1 到 50 个值" }
                        }
                        "gt", "gte", "lt", "lte" -> {
                            if (type == "Date") LocalDate.parse(value.toString()) else BigDecimal(value.toString())
                        }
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
    ): Future<JsonArray> {
        require(search.length <= 100) { "关联搜索最多允许 100 个字符" }
        require(limit in 1..50) { "关联查询 limit 必须在 1 到 50 之间" }
        val definition = metadata.find(target)
        if (definition == null) return externalReferences.search(target, search, limit, context)
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "code"
        val searchFields = (listOf(displayField) + definition.listFields).distinct()
            .filter { it == "code" || definition.field(it) != null }
        return list(
            target,
            1,
            limit,
            context,
            DocumentListQuery(search = search, searchFields = searchFields),
        ).map { result ->
            val options = JsonArray()
            result.getJsonArray("items").forEach { value ->
                val document = value as JsonObject
                val id = document.getString("id") ?: return@forEach
                options.add(
                    JsonObject()
                        .put("id", id)
                        .put("label", document.getValue(displayField)?.toString() ?: document.getString("code") ?: id)
                        .put("description", document.getString("code")),
                )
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
        if (definition == null) return externalReferences.getOption(target, parseId(id), context)
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "code"
        return store.get(target, definition, parseId(id), context).map { document ->
            document?.let {
                JsonObject()
                    .put("id", id)
                    .put("label", it.getValue(displayField)?.toString() ?: it.getString("code") ?: id)
                    .put("description", it.getString("code"))
            }
        }
    }

    private fun assignGeneratedCode(definition: DocumentDefinition, data: JsonObject) {
        if (definition.field("code")?.autoGenerate != true) return
        val prefix = definition.name.split("_").joinToString("") { it.take(1) }.uppercase()
        data.put("code", prefix + "-" + UUID.randomUUID().toString().take(8).uppercase())
    }

    private fun validateDocument(
        definition: DocumentDefinition,
        data: JsonObject,
        creating: Boolean,
        submittedData: JsonObject = data,
    ) {
        val allowed = definition.fields.map { it.name }.toSet() + if (creating) emptySet() else setOf("version")
        val unknown = data.fieldNames().firstOrNull { it !in allowed }
        if (unknown != null) {
            throw DocumentValidationException("未知字段：$unknown", unknown, "UNKNOWN_FIELD")
        }
        validateFields(definition.fields, data, "", definition.children, submittedData)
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
    ) {
        val childrenByTarget = children.associateBy { it.targetName }
        fields.forEach { field ->
            val fieldPath = if (location.isBlank()) field.name else location + "." + field.name
            if (field.readOnly && submittedData.containsKey(field.name)) {
                val submittedValue = submittedData.getValue(field.name)
                val generatedCodeWasNotProvided = field.name == "code" && field.autoGenerate &&
                    (submittedValue == null || submittedValue.toString().isBlank())
                val generatedCodeWasUnchanged = field.name == "code" && field.autoGenerate &&
                    submittedValue == data.getValue(field.name)
                if (!generatedCodeWasNotProvided && !generatedCodeWasUnchanged) {
                    throw DocumentValidationException("字段只读，不能由请求修改", fieldPath, "READ_ONLY")
                }
            }
            val value = data.getValue(field.name)
            if (value == null || (value is String && value.isBlank())) {
                if (field.required) {
                    throw DocumentValidationException(field.label + "不能为空", fieldPath, "REQUIRED")
                }
                return@forEach
            }
            when (field.type) {
                "Text" ->
                    if (value !is String) {
                        throw DocumentValidationException("必须是文本", fieldPath, "INVALID_TYPE")
                    }
                "Select" ->
                    if (value.toString() !in field.options) {
                        throw DocumentValidationException("字段值不在允许选项内", fieldPath, "INVALID_OPTION")
                    }
                "Link" -> parseId(value.toString(), fieldPath)
                "Date" -> parseDate(value.toString(), fieldPath)
                "Money", "Quantity", "Decimal" -> parseDecimal(value, fieldPath)
                "Table" -> {
                    val rows =
                        value as? JsonArray
                            ?: throw DocumentValidationException("必须是明细数组", fieldPath, "INVALID_TYPE")
                    val child =
                        childrenByTarget[field.target]
                            ?: throw DocumentValidationException("子表定义不存在", fieldPath, "UNKNOWN_CHILD")
                    if (field.required && rows.isEmpty()) {
                        throw DocumentValidationException("至少需要一条明细", fieldPath, "REQUIRED")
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
                        val allowed = child.fields.map { it.name }.toSet() + setOf("id", "code")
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
                        )
                    }
                }
            }
        }
    }

    private fun validateReferences(
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
    ): Future<Void> {
        var validation: Future<Void> = Future.succeededFuture()

        fun checkReference(
            targetName: String?,
            value: Any?,
            fieldPath: String,
        ) {
            if (targetName.isNullOrBlank() || value == null) return
            val id = parseId(value.toString(), fieldPath)
            val target = metadata.find(targetName)
            validation =
                validation.compose {
                    val exists =
                        if (target != null) {
                            store.exists(target.doctype, target, id, context)
                        } else {
                            externalReferences.exists(targetName, id, context)
                        }
                    exists.compose { found ->
                        if (found) {
                            Future.succeededFuture<Void>()
                        } else {
                            Future.failedFuture<Void>(
                                DocumentValidationException("关联记录不存在", fieldPath, "INVALID_REFERENCE"),
                            )
                        }
                    }
                }
        }
        definition.fields.filter { it.type == "Link" }.forEach { field ->
            checkReference(field.target, data.getValue(field.name), field.name)
        }
        definition.children.forEach { child ->
            val rows = data.getJsonArray(child.name) ?: return@forEach
            rows.forEachIndexed { index, value ->
                val row = value as JsonObject
                child.fields.filter { it.type == "Link" }.forEach { field ->
                    checkReference(field.target, row.getValue(field.name), child.name + "[$index]." + field.name)
                }
            }
        }
        return validation
    }

    private fun parseDecimal(
        value: Any?,
        field: String,
    ): BigDecimal =
        try {
            BigDecimal(value.toString()).setScale(6, java.math.RoundingMode.HALF_UP)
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
