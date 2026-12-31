package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.util.UUID

private data class DictionaryValueUse(
    val field: FieldDefinition,
    val value: String,
    val path: String,
    val existingValue: String?,
)

/**
 * Tenant-managed Select dictionaries are a small, isolated runtime capability.
 * DocumentRuntime delegates here instead of depending on dictionary archive fields.
 */
internal class DocumentDictionaryRuntime(
    private val metadata: MetadataRegistry,
    private val store: DocumentStore,
) {
    fun validateOptionChanges(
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

    fun validateCanBeDeleted(
        definition: DocumentDefinition,
        document: JsonObject,
    ) {
        if (definition.doctype != "Option Dictionary") return
        val code = document.getString("dictionary_code") ?: return
        if (isDictionaryReferenced(code)) {
            throw DocumentValidationException(
                "该字典已被业务字段引用，不能删除；请先移除 Metadata 引用，或停用不再使用的字典项。",
                "dictionary_code",
                "DICTIONARY_IN_USE",
            )
        }
    }

    fun validateValues(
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
            fields.filter { it.type == FieldType.SELECT && !it.dictionary.isNullOrBlank() }.forEach { field ->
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
        definition.fields.filter { it.type == FieldType.TABLE }.forEach { tableField ->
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
                    val parsedId = runCatching { UUID.fromString(dictionaryId) }.getOrNull()
                        ?: return@compose Future.failedFuture<Void>("字典记录 ID 无效：$code")
                    store.get(
                        dictionaryDefinition.doctype,
                        dictionaryDefinition,
                        parsedId,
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

    private fun isDictionaryReferenced(code: String): Boolean =
        metadata.all().any { definition ->
            definition.fields.any { it.dictionary == code } ||
                definition.children.any { child -> child.fields.any { it.dictionary == code } }
        }
}
