package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject

class SchemaMigrationRequiredException(
    message: String,
) : IllegalStateException(message)

/**
 * Rejects metadata edits that would silently orphan columns or change their physical meaning.
 * Additive fields are safe; removals, remaps, type changes and nullability changes need migrations.
 */
class MetadataSchemaEvolutionValidator {
    fun validate(
        previous: JsonObject,
        current: JsonObject,
    ) {
        val doctype = current.getString("doctype") ?: "Unknown DocType"
        if (previous.getString("table") != current.getString("table")) {
            throw SchemaMigrationRequiredException("$doctype 修改主表映射需要显式迁移")
        }
        validateFields(doctype, "fields", previous.getJsonArray("fields"), current.getJsonArray("fields"))
        val oldChildren = childrenByParentField(previous.getJsonArray("children"))
        val newChildren = childrenByParentField(current.getJsonArray("children"))
        (oldChildren.keys - newChildren.keys).forEach { name ->
            throw SchemaMigrationRequiredException("$doctype 删除子表 $name 需要显式迁移")
        }
        oldChildren.forEach { (name, oldChild) ->
            val newChild = newChildren.getValue(name)
            if (oldChild.getString("table") != newChild.getString("table")) {
                throw SchemaMigrationRequiredException("$doctype 子表 $name 修改表映射需要显式迁移")
            }
            validateFields(
                doctype,
                "children.$name.fields",
                oldChild.getJsonArray("fields"),
                newChild.getJsonArray("fields"),
            )
        }
    }

    private fun validateFields(
        doctype: String,
        location: String,
        previous: JsonArray?,
        current: JsonArray?,
    ) {
        val oldFields = fieldsByName(previous)
        val newFields = fieldsByName(current)
        val oldCode = oldFields["code"]
        val oldCodeRequired = oldCode?.getBoolean("required") ?: false
        val legacyNumberReplacement = if (oldCode != null) {
            newFields.values.singleOrNull { field ->
                val fieldName = field.getString("name").orEmpty()
                (fieldName.endsWith("_code") || fieldName.endsWith("_no")) &&
                    field.getString("type") == "Text" &&
                    field.getBoolean("required", false) == oldCodeRequired &&
                    field.getBoolean("unique", false)
            }
        } else {
            null
        }
        (oldFields.keys - newFields.keys).forEach { name ->
            if (name != "code" || legacyNumberReplacement == null) {
                throw SchemaMigrationRequiredException("$doctype 删除字段 $location.$name 需要显式迁移")
            }
        }
        oldFields.forEach { (name, oldField) ->
            val newField = newFields[name]
                ?: (if (name == "code") legacyNumberReplacement else null)
                ?: throw SchemaMigrationRequiredException(
                    "$doctype 删除字段 $location.$name 需要显式迁移",
                )
            val oldRequired = oldField.getBoolean("required") ?: false
            val newRequired = newField.getBoolean("required") ?: false
            if (
                oldField.getString("type") != newField.getString("type") ||
                oldField.getString("target") != newField.getString("target") ||
                oldRequired != newRequired
            ) {
                throw SchemaMigrationRequiredException(
                    "$doctype 修改字段 $location.$name 的类型、关联目标或必填属性需要显式迁移",
                )
            }
        }
    }

    private fun fieldsByName(fields: JsonArray?): Map<String, JsonObject> =
        fields?.mapNotNull { it as? JsonObject }?.associateBy { requireNotNull(it.getString("name")) } ?: emptyMap()

    private fun childrenByParentField(children: JsonArray?): Map<String, JsonObject> =
        children?.mapNotNull { it as? JsonObject }?.associateBy { child ->
            child.getString("parentField")
                ?: child.getString("name")
                ?: child.getString("doctype")
                ?: throw IllegalArgumentException("Metadata 子表快照缺少 parentField 和 doctype")
        } ?: emptyMap()
}
