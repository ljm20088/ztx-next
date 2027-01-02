package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal

/**
 * 执行 Metadata 声明的有限字段计算。
 *
 * 输入值的解析与错误字段定位复用 DocumentRuntime 的十进制解析契约；
 * 该引擎不访问 Store、请求上下文或业务 DocType。
 */
internal object DocumentCalculationEngine {
    fun apply(
        definition: DocumentDefinition,
        data: JsonObject,
        parseDecimal: (Any?, String, Int) -> BigDecimal,
    ) {
        applyMultiplicationCalculations(definition.fields, data, "", parseDecimal)
        definition.children.forEach { child ->
            val rows = data.getJsonArray(child.name) ?: return@forEach
            rows.forEachIndexed { index, value ->
                val row = value as? JsonObject ?: return@forEachIndexed
                applyMultiplicationCalculations(child.fields, row, "${child.name}[$index]", parseDecimal)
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
                    total = total.add(
                        parseDecimal(raw, "$tableName[$index].${sourceField.name}", sourceField.numericPrecision),
                    )
                }
            }
            data.put(field.name, total.setScale(calculation.precision, calculation.roundingMode.javaRoundingMode))
        }
    }

    private fun applyMultiplicationCalculations(
        fields: List<FieldDefinition>,
        values: JsonObject,
        location: String,
        parseDecimal: (Any?, String, Int) -> BigDecimal,
    ) {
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
}
