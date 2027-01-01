package com.ztx.erp.runtime

import com.ztx.erp.runtime.FieldType
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.util.UUID

/**
 * Validates structured list filters against the DocType field and operator contract.
 */
internal class DocumentListFilterValidator(
    private val parseId: (String, String) -> UUID,
    private val parseDate: (String, String) -> Unit,
    private val parseDecimal: (Any?, String, Int) -> BigDecimal,
) {
    fun validate(filters: JsonObject, definition: DocumentDefinition): Set<String> {
        require(filters.encode().length <= 8_000) { "筛选条件 JSON 不能超过 8000 个字符" }
        validateFilterNode(filters, definition, 0, intArrayOf(0))
        return collectFilterFields(filters)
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
            FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL -> parseDecimal(value, field, 6)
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
}
