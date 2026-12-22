package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID

private data class DictionaryValueUse(
    val field: FieldDefinition,
    val value: String,
    val path: String,
    val existingValue: String?,
)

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
    fun getNumberRule(doctype: String, context: RequestContext): Future<DocumentNumberRule?> =
        Future.succeededFuture(null)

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

    fun delete(
        doctype: String,
        definition: DocumentDefinition,
        id: UUID,
        version: Long,
        context: RequestContext,
    ): Future<Boolean> = Future.failedFuture("删除操作未实现")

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
        applyFieldDefaults(definition, data)
        val behaviorContext = DocumentContext(context)
        behaviors.beforeCreate(definition.doctype, data, behaviorContext)
        behaviors.validate(definition.doctype, data, behaviorContext)
        behaviors.beforeSave(definition.doctype, data, behaviorContext)

        // 普通字段和子表校验保持同步；必填唯一文本字段的空值暂缓到编号规则读取后判断，
        // 因为 AUTO 模式会由后端补齐该字段。
        val candidateNumberFields = definition.fields
            .filter { it.type == "Text" && it.required && it.unique }
        val prevalidatedData = JsonObject(data.encode())
        candidateNumberFields.forEach { field ->
            val value = prevalidatedData.getValue(field.name)
            if (value == null || (value is String && value.isBlank())) {
                prevalidatedData.put(field.name, "__PENDING_NUMBER__")
            }
        }
        validateDocument(definition, prevalidatedData, creating = true, submittedData = submittedData)

        return store.getNumberRule(definition.doctype, context).compose { rule ->
            val numberField = rule?.takeIf { it.mode == "AUTO" }?.numberField
            val supplied = numberField?.let(submittedData::getValue)
            if (numberField != null && supplied != null && supplied.toString().isNotBlank()) {
                return@compose Future.failedFuture(
                    DocumentValidationException("自动编号由系统生成，不能由请求指定", numberField, "READ_ONLY"),
                )
            }
            if (numberField != null) {
                data.put(numberField, "__PENDING_NUMBER__")
            }
            validateDocument(definition, data, creating = true, submittedData = submittedData)
            validateReferences(definition, data, context).compose {
                validateDictionaryValues(definition, data, context)
            }.compose {
                val generated: Future<Void> = if (rule != null && rule.mode == "AUTO") {
                    store.nextNumber(rule, context).map { number ->
                        data.put(rule.numberField, number)
                        null
                    }
                } else {
                    Future.succeededFuture()
                }
                generated.compose {
                    validateDocument(definition, data, creating = true, submittedData = submittedData)
                    val configuredRule = rule
                    if (configuredRule == null) {
                        store.create(definition.doctype, definition, data, context)
                    } else {
                        val numberValue = data.getValue(configuredRule.numberField)?.toString().orEmpty()
                        store.isNumberAvailable(configuredRule, numberValue, null, context).compose { available ->
                            if (!available) {
                                Future.failedFuture(
                                    DocumentValidationException(
                                        "编号已存在，请输入其他编号",
                                        configuredRule.numberField,
                                        "DUPLICATE_NUMBER",
                                    ),
                                )
                            } else {
                                store.create(definition.doctype, definition, data, context)
                            }
                        }
                    }
                }
            }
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

    fun delete(
        doctype: String,
        id: String,
        version: Long,
        context: RequestContext = RequestContext.prototype(),
    ): Future<Boolean> {
        if (version <= 0) {
            throw DocumentValidationException("删除文档需要有效版本号", "version", "VERSION_REQUIRED")
        }
        val definition = metadata.get(doctype)
        val documentId = parseId(id)
        return store.get(definition.doctype, definition, documentId, context).compose { current ->
            when {
                current == null -> Future.succeededFuture(false)
                current.getLong("version") != version ->
                    Future.failedFuture(
                        DocumentValidationException("文档已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT"),
                    )
                else -> {
                    if (definition.doctype == "Option Dictionary") validateDictionaryCanBeDeleted(current)
                    store.delete(definition.doctype, definition, documentId, version, context).compose { deleted ->
                        if (deleted) Future.succeededFuture(true)
                        else Future.failedFuture(
                            DocumentValidationException("文档版本冲突，请重新加载", "version", "VERSION_CONFLICT"),
                        )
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
        return store.getNumberRule(definition.doctype, context).compose { rule ->
            store.get(definition.doctype, definition, documentId, context).compose { current ->
                when {
                    current == null -> Future.succeededFuture<JsonObject?>(null)
                    current.getLong("version") != version ->
                        Future.failedFuture(
                            DocumentValidationException("文档已被其他请求修改，请重新加载", "version", "VERSION_CONFLICT"),
                        )
                    else -> {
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
                        validateDictionaryOptionChanges(definition, current, data)
                        val behaviorContext = DocumentContext(context)
                        behaviors.beforeUpdate(definition.doctype, data, current, behaviorContext)
                        behaviors.validate(definition.doctype, data, behaviorContext)
                        behaviors.beforeSave(definition.doctype, data, behaviorContext)
                        if (numberField != null && (!rule!!.allowEditAfterCreate || !submittedData.containsKey(numberField))) {
                            data.put(numberField, current.getValue(numberField))
                        }
                        validateDocument(definition, data, creating = false, submittedData = submittedData)
                        validateReferences(definition, data, context).compose {
                            validateDictionaryValues(definition, data, context, current)
                        }.compose {
                            val persist = {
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
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "id"
        val searchFields = (listOf(displayField) + definition.listFields).distinct()
            .filter { definition.field(it) != null }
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
                        .put("label", document.getValue(displayField)?.toString() ?: id),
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
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "id"
        return store.get(target, definition, parseId(id), context).map { document ->
            document?.let {
                JsonObject()
                    .put("id", id)
                    .put("label", it.getValue(displayField)?.toString() ?: id)
            }
        }
    }


    fun listNumberRules(context: RequestContext = RequestContext.prototype()): Future<JsonArray> {
        val result = JsonArray()
        var chain: Future<Void> = Future.succeededFuture()
        metadata.all().forEach { definition ->
            chain = chain.compose {
                store.getNumberRule(definition.doctype, context).map { rule ->
                    val numberFields = definition.fields
                        .filter { it.type == "Text" && it.unique && it.required }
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
        val numberField = input.getString("numberField")?.trim().orEmpty()
        val field = definition.field(numberField)
            ?: throw DocumentValidationException("编号字段未在 Metadata 中声明", "numberField", "INVALID_NUMBER_FIELD")
        if (field.type != "Text" || !field.required || !field.unique) {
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
                if (field.type == "Table") {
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
        validateFields(definition.fields, data, "", definition.children, submittedData, creating)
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
    ) {
        val childrenByTarget = children.associateBy { it.targetName }
        fields.forEach { field ->
            val fieldPath = if (location.isBlank()) field.name else location + "." + field.name
            if (field.readOnly && submittedData.containsKey(field.name)) {
                val submittedValue = submittedData.getValue(field.name)
                if (creating || submittedValue != data.getValue(field.name)) {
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
                    if (field.dictionary.isNullOrBlank() && value.toString() !in field.options) {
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
                        val allowed = child.fields.map { it.name }.toSet() + setOf("id", "line_no")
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
                        )
                    }
                }
            }
        }
    }

    /**
     * Dictionary-backed Select values are validated against the tenant's editable
     * Option Dictionary records. Static options remain supported for small, fixed
     * technical enums that are not intended to be maintained as business data.
     */
    /**
     * Once a DocType uses a dictionary code, physical option removal or code mutation
     * is blocked. Users should disable obsolete options so historical labels remain
     * available; labels may still be corrected without changing stored values.
     */
    private fun validateDictionaryOptionChanges(
        definition: DocumentDefinition,
        current: JsonObject,
        submitted: JsonObject,
    ) {
        if (definition.doctype != "Option Dictionary") return
        val code = current.getString("dictionary_code") ?: return
        if (!isDictionaryReferenced(code)) return
        if (submitted.containsKey("dictionary_code") && submitted.getString("dictionary_code") != code) {
            throw DocumentValidationException(
                "该字典已被业务字段引用，不能修改字典编码。",
                "dictionary_code",
                "DICTIONARY_CODE_IN_USE",
            )
        }

        if (!submitted.containsKey("items")) return
        val oldRows = current.getJsonArray("items") ?: JsonArray()
        val newRows = submitted.getJsonArray("items") ?: JsonArray()
        val newById = newRows.mapNotNull { it as? JsonObject }
            .mapNotNull { row -> row.getString("id")?.let { it to row } }
            .toMap()
        val unsafeChange = oldRows.mapNotNull { it as? JsonObject }.any { oldRow ->
            val oldId = oldRow.getString("id") ?: return@any false
            val newRow = newById[oldId] ?: return@any true
            newRow.getString("value") != oldRow.getString("value")
        }
        if (unsafeChange) {
            throw DocumentValidationException(
                "该字典已被业务字段引用，不能删除字典项或修改选项编码；请将不再使用的选项停用。",
                "items",
                "DICTIONARY_OPTION_IN_USE",
            )
        }
    }

    private fun validateDictionaryCanBeDeleted(dictionary: JsonObject) {
        val code = dictionary.getString("dictionary_code") ?: return
        if (isDictionaryReferenced(code)) {
            throw DocumentValidationException(
                "该字典已被业务字段引用，不能删除；请先移除 Metadata 引用，或停用不再使用的字典项。",
                "dictionary_code",
                "DICTIONARY_IN_USE",
            )
        }
    }

    private fun isDictionaryReferenced(code: String): Boolean =
        metadata.all().any { definition ->
            definition.fields.any { it.dictionary == code } ||
                definition.children.any { child -> child.fields.any { it.dictionary == code } }
        }

    /**
     * Dictionary-backed Select values are checked against tenant-maintained options.
     * Existing values remain valid when an option is disabled or removed so that
     * editing an unrelated field never breaks historical documents.
     */
    private fun validateDictionaryValues(
        definition: DocumentDefinition,
        data: JsonObject,
        context: RequestContext,
        current: JsonObject? = null,
    ): Future<Void> {
        val usages = mutableListOf<DictionaryValueUse>()

        fun collect(
            fields: List<FieldDefinition>,
            source: JsonObject,
            currentSource: JsonObject?,
            prefix: String = "",
        ) {
            fields.filter { it.type == "Select" && !it.dictionary.isNullOrBlank() }.forEach { field ->
                val value = source.getValue(field.name)
                if (value != null && value.toString().isNotBlank()) {
                    val path = if (prefix.isBlank()) field.name else "$prefix.${field.name}"
                    usages += DictionaryValueUse(
                        field = field,
                        value = value.toString(),
                        path = path,
                        existingValue = currentSource?.getValue(field.name)?.toString(),
                    )
                }
            }
        }

        collect(definition.fields, data, current)
        definition.fields.filter { it.type == "Table" }.forEach { tableField ->
            val child = definition.children.firstOrNull { it.name == tableField.name } ?: return@forEach
            val rows = data.getJsonArray(tableField.name) ?: return@forEach
            val currentRows = current?.getJsonArray(tableField.name)?.mapNotNull { it as? JsonObject }.orEmpty()
            rows.forEachIndexed { index, value ->
                val row = value as? JsonObject ?: return@forEachIndexed
                val rowId = row.getString("id")
                val currentRow = currentRows.firstOrNull { it.getString("id") == rowId }
                collect(child.fields, row, currentRow, "${tableField.name}[$index]")
            }
        }
        if (usages.isEmpty()) return Future.succeededFuture()

        val dictionaryDefinition = runCatching { metadata.get("Option Dictionary") }.getOrNull()
            ?: return Future.failedFuture("字典档案 DocType 尚未注册")

        val activeValues = linkedMapOf<String, Set<String>>()
        var loading: Future<Void> = Future.succeededFuture()
        usages.mapNotNull { it.field.dictionary }.distinct().forEach { code ->
            loading = loading.compose {
                val condition = JsonObject()
                    .put("type", "condition")
                    .put("field", "dictionary_code")
                    .put("operator", "eq")
                    .put("value", code)
                val filters = JsonObject()
                    .put("type", "group")
                    .put("logic", "and")
                    .put("children", JsonArray().add(condition))
                store.list(
                    dictionaryDefinition.doctype,
                    dictionaryDefinition,
                    1,
                    2,
                    DocumentListQuery(filters = filters),
                    context,
                ).compose { result ->
                    val records = result.getJsonArray("items") ?: JsonArray()
                    val match = records.mapNotNull { it as? JsonObject }
                        .singleOrNull { it.getString("dictionary_code") == code }
                        ?: return@compose Future.failedFuture<Void>("字典不存在或编码重复：$code")
                    val dictionaryId = match.getString("id")
                        ?: return@compose Future.failedFuture<Void>("字典记录缺少 ID：$code")
                    store.get(
                        dictionaryDefinition.doctype,
                        dictionaryDefinition,
                        parseId(dictionaryId, "dictionary_code"),
                        context,
                    ).compose { dictionary ->
                        if (dictionary == null) {
                            Future.failedFuture<Void>("字典不存在：$code")
                        } else {
                            val options = dictionary.getJsonArray("items") ?: JsonArray()
                            val enabled = options.mapNotNull { item ->
                                val option = item as? JsonObject ?: return@mapNotNull null
                                if (option.getString("status", "Active") == "Disabled") null
                                else option.getString("value")
                            }.toSet()
                            activeValues[code] = enabled
                            Future.succeededFuture<Void>()
                        }
                    }
                }
            }
        }

        return loading.compose {
            val invalid = usages.firstOrNull { use ->
                val enabled = use.field.dictionary?.let { activeValues[it] }.orEmpty()
                use.value !in enabled && use.existingValue != use.value
            }
            if (invalid == null) {
                Future.succeededFuture<Void>()
            } else {
                Future.failedFuture(
                    DocumentValidationException(
                        "${invalid.field.label} 的值不在字典 ${invalid.field.dictionary} 的启用选项中：${invalid.value}",
                        invalid.path,
                        "INVALID_OPTION",
                    ),
                )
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
