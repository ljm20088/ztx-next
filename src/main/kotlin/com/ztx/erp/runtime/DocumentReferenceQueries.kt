package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.util.UUID

/**
 * Resolves Link field options and values for search, selection, and Fetch From.
 *
 * Keeps reference-query concerns together while delegating persistence, permissions,
 * external references, and filter semantics to their existing runtime capabilities.
 */
internal class DocumentReferenceQueries(
    private val metadata: MetadataRegistry,
    private val store: DocumentStore,
    private val externalReferences: ExternalReferenceRegistry,
    private val expectedScope: DocumentScope,
    private val parseId: (String, String) -> UUID,
    private val matchesFilter: (FieldType, Any?, Any?) -> Boolean,
) {
    private fun parseReferenceId(value: String): UUID = parseId(value, "id")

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
        if (definition == null) return externalReferences.getOption(target, parseReferenceId(id), context)
        val displayField = definition.displayField ?: definition.fields.firstOrNull()?.name ?: "id"
        val displayAllowed = DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, displayField)
        val identifierAllowed = definition.identifierField?.let {
            DocumentPermissionEvaluator.canReadField(context, expectedScope, definition, it)
        } ?: false
        return store.get(definition, parseReferenceId(id), context).map { document ->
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
        return store.get(targetDefinition, parseReferenceId(id), context).compose { sourceDocument ->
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
}
