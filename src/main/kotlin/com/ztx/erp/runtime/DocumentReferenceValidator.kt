package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.util.UUID

/**
 * 保存时校验主表和子表的 Link 引用。
 *
 * 同目标 DocType 的无 filters 引用按批量查询，带 filters 和外部引用
 * 保持逐条校验；最终仍按原始字段/明细顺序返回首个业务错误。
 */
internal class DocumentReferenceValidator(
    private val metadata: MetadataRegistry,
    private val store: DocumentStore,
    private val externalReferences: ExternalReferenceRegistry,
    private val parseId: (String, String) -> UUID,
) {
    fun validate(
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

    internal fun matchesFilter(type: FieldType, actual: Any?, expected: Any?): Boolean {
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
}
