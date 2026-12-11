package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.math.RoundingMode

/**
 * Executes the bounded declarative rule vocabulary stored in DocType JSON metadata.
 * This interpreter contains generic operators only and no DocType-specific branches.
 */
class DocumentRuleEngine {
    private val supportedTypes =
        setOf(
            "minRows",
            "numberCompare",
            "multiply",
            "sumMultiply",
            "default",
            "currentValueEquals",
        )
    private val supportedEvents = setOf("beforeCreate", "beforeUpdate", "beforeSave")

    fun validate(definitions: Collection<DocumentDefinition>) {
        definitions.forEach { definition ->
            definition.rules.forEachIndexed { index, rule ->
                require(rule.type in supportedTypes) {
                    "${definition.doctype} rules[$index] 不支持规则类型：${rule.type}"
                }
                require(rule.event in supportedEvents) {
                    "${definition.doctype} rules[$index] 不支持事件：${rule.event}"
                }
                validateRule(definition.doctype, index, rule)
            }
        }
    }

    fun beforeCreate(
        definition: DocumentDefinition,
        data: JsonObject,
    ): JsonObject = execute(definition, "beforeCreate", data, null)

    fun beforeUpdate(
        definition: DocumentDefinition,
        data: JsonObject,
        current: JsonObject,
    ): JsonObject = execute(definition, "beforeUpdate", data, current)

    private fun validateRule(
        doctype: String,
        index: Int,
        rule: DocumentRuleDefinition,
    ) {
        val config = rule.config

        fun required(key: String) {
            require(!config.getString(key).isNullOrBlank()) {
                "$doctype rules[$index] 缺少配置：$key"
            }
        }

        when (rule.type) {
            "minRows" -> {
                required("field")
                require((config.getInteger("minimum") ?: 1) >= 0) {
                    "$doctype rules[$index] minimum 不能小于零"
                }
            }

            "numberCompare" -> {
                required("field")
                require(config.getString("operator") in setOf("gt", "gte", "lt", "lte", "eq")) {
                    "$doctype rules[$index] operator 无效"
                }
                require(config.containsKey("value")) { "$doctype rules[$index] 缺少配置：value" }
            }

            "multiply", "sumMultiply" -> {
                required("collection")
                required("left")
                required("right")
                required("target")
            }

            "default" -> {
                required("field")
                require(config.containsKey("value") || !config.getString("source").isNullOrBlank()) {
                    "$doctype rules[$index] 必须指定 value 或 source"
                }
            }

            "currentValueEquals" -> {
                required("field")
                require(config.containsKey("value")) { "$doctype rules[$index] 缺少配置：value" }
            }
        }
    }

    private fun execute(
        definition: DocumentDefinition,
        event: String,
        data: JsonObject,
        current: JsonObject?,
    ): JsonObject {
        definition.rules
            .filter { it.event == event || it.event == "beforeSave" }
            .forEach { rule ->
                when (rule.type) {
                    "minRows" -> validateMinimumRows(rule, data)
                    "numberCompare" -> validateNumber(rule, data)
                    "multiply" -> multiply(rule, data)
                    "sumMultiply" -> sumMultiply(rule, data)
                    "default" -> applyDefault(rule, data)
                    "currentValueEquals" -> validateCurrentValue(rule, current)
                }
            }
        return data
    }

    private fun validateMinimumRows(
        rule: DocumentRuleDefinition,
        data: JsonObject,
    ) {
        val field = rule.config.getString("field")!!
        val minimum = rule.config.getInteger("minimum") ?: 1
        val rows = data.getJsonArray(field)
        if (rows == null || rows.size() < minimum) {
            throw DocumentValidationException(
                rule.config.getString("message") ?: "明细数量不足",
                field,
                rule.config.getString("code") ?: "MIN_ROWS",
            )
        }
    }

    private fun validateNumber(
        rule: DocumentRuleDefinition,
        data: JsonObject,
    ) {
        val path = rule.config.getString("field")!!
        val parts = path.split("[].")
        val collection = parts.firstOrNull().orEmpty()
        val field = parts.getOrNull(1)
        val rows = if (field == null) null else data.getJsonArray(collection)
        if (rows != null && field != null) {
            rows.forEachIndexed { index, value ->
                val row = value as JsonObject
                compareNumber(rule, row.getValue(field), "$collection[$index].$field")
            }
        } else {
            compareNumber(rule, data.getValue(path), path)
        }
    }

    private fun compareNumber(
        rule: DocumentRuleDefinition,
        actualValue: Any?,
        fieldPath: String,
    ) {
        val actual = decimal(actualValue, fieldPath)
        val expected = decimal(rule.config.getValue("value"), fieldPath)
        val valid =
            when (rule.config.getString("operator")) {
                "gt" -> actual > expected
                "gte" -> actual >= expected
                "lt" -> actual < expected
                "lte" -> actual <= expected
                "eq" -> actual.compareTo(expected) == 0
                else -> false
            }
        if (!valid) {
            throw DocumentValidationException(
                rule.config.getString("message") ?: "数值不符合规则",
                fieldPath,
                rule.config.getString("code") ?: "RULE_VIOLATION",
            )
        }
    }

    private fun multiply(
        rule: DocumentRuleDefinition,
        data: JsonObject,
    ) {
        val collection = rule.config.getString("collection")!!
        val left = rule.config.getString("left")!!
        val right = rule.config.getString("right")!!
        val target = rule.config.getString("target")!!
        data.getJsonArray(collection)?.forEachIndexed { index, value ->
            val row = value as JsonObject
            val product =
                decimal(row.getValue(left), "$collection[$index].$left")
                    .multiply(decimal(row.getValue(right), "$collection[$index].$right"))
            row.put(target, product.setScale(6, RoundingMode.HALF_UP))
        }
    }

    private fun sumMultiply(
        rule: DocumentRuleDefinition,
        data: JsonObject,
    ) {
        val collection = rule.config.getString("collection")!!
        val left = rule.config.getString("left")!!
        val right = rule.config.getString("right")!!
        val target = rule.config.getString("target")!!
        val total =
            (data.getJsonArray(collection) ?: JsonArray()).fold(BigDecimal.ZERO) { sum, value ->
                val row = value as JsonObject
                val lineAmount =
                    decimal(row.getValue(left), "$collection.$left")
                        .multiply(decimal(row.getValue(right), "$collection.$right"))
                sum.add(lineAmount)
            }
        data.put(target, total.setScale(6, RoundingMode.HALF_UP))
    }

    private fun applyDefault(
        rule: DocumentRuleDefinition,
        data: JsonObject,
    ) {
        val path = rule.config.getString("field")!!
        val parts = path.split("[].")
        val source = rule.config.getString("source")
        val fallback = rule.config.getValue("value")
        if (parts.size == 2) {
            data.getJsonArray(parts[0])?.forEach { value ->
                val row = value as JsonObject
                if (!row.containsKey(parts[1])) {
                    val resolved =
                        source?.let { row.getValue(it) } ?: fallback
                    if (resolved != null) row.put(parts[1], resolved)
                }
            }
        } else if (!data.containsKey(path) && fallback != null) {
            data.put(path, fallback)
        }
    }

    private fun validateCurrentValue(
        rule: DocumentRuleDefinition,
        current: JsonObject?,
    ) {
        val field = rule.config.getString("field")!!
        val expected = rule.config.getValue("value")
        if (current?.getValue(field)?.toString() != expected.toString()) {
            throw DocumentValidationException(
                rule.config.getString("message") ?: "当前状态不允许此操作",
                field,
                rule.config.getString("code") ?: "INVALID_STATE",
            )
        }
    }

    private fun decimal(
        value: Any?,
        field: String,
    ): BigDecimal =
        try {
            BigDecimal(value.toString()).setScale(6, RoundingMode.HALF_UP)
        } catch (_: Exception) {
            throw DocumentValidationException("必须是有效数值", field, "INVALID_NUMBER")
        }
}
