package com.ztx.erp.purchase.purchaseorder

import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehavior
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.ZtxRoute
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate


open class PurchaseOrder : DocumentBehavior {
    override fun beforeCreate(document: JsonObject, context: DocumentContext) {
        document.put("status", "Draft")
    }

    override fun beforeUpdate(document: JsonObject, current: JsonObject, context: DocumentContext) {
        if (current.getString("status") != "Draft") {
            throw DocumentValidationException("只有草稿采购订单允许编辑", "status", "DOCUMENT_NOT_EDITABLE")
        }
    }

    override fun validate(document: JsonObject, context: DocumentContext) {
        val items = document.getJsonArray("items") ?: return
        items.forEachIndexed { index, value ->
            val row = value as JsonObject
            val quantity = row.getValue("quantity")?.let {
                decimal(it, "items[" + index + "].quantity")
            }
            val unitPrice = row.getValue("unit_price")?.let {
                decimal(it, "items[" + index + "].unit_price")
            }
            if (quantity != null && quantity <= BigDecimal.ZERO) {
                throw DocumentValidationException("采购数量必须大于零", "items[" + index + "].quantity", "INVALID_QUANTITY")
            }
            if (unitPrice != null && unitPrice < BigDecimal.ZERO) {
                throw DocumentValidationException("单价不能小于零", "items[" + index + "].unit_price", "INVALID_AMOUNT")
            }
        }
    }

    override fun beforeSave(document: JsonObject, context: DocumentContext) {
        val items = document.getJsonArray("items") ?: JsonArray()
        var total = BigDecimal.ZERO
        items.forEachIndexed { index, value ->
            val row = value as JsonObject
            val quantityValue = row.getValue("quantity")
            val unitPriceValue = row.getValue("unit_price")
            val taxRate = row.getValue("tax_rate")?.let { decimal(it, "items[" + index + "].tax_rate") } ?: BigDecimal.ZERO
            row.put("tax_rate", taxRate)
            row.put("received_quantity", row.getValue("received_quantity") ?: BigDecimal.ZERO)
            if (quantityValue == null || unitPriceValue == null) {
                if (quantityValue != null) {
                    row.put("remaining_quantity", decimal(quantityValue, "items[" + index + "].quantity"))
                }
                return@forEachIndexed
            }
            val quantity = decimal(quantityValue, "items[" + index + "].quantity")
            val unitPrice = decimal(unitPriceValue, "items[" + index + "].unit_price")
            row.put("remaining_quantity", row.getValue("remaining_quantity") ?: quantity)
            val amount = quantity.multiply(unitPrice).setScale(6, RoundingMode.HALF_UP)
            row.put("amount", amount)
            total = total.add(amount)
        }
        document.put("total_amount", total.setScale(6, RoundingMode.HALF_UP))
    }

    fun calculateTotal(items: JsonArray): BigDecimal =
        items.fold(BigDecimal.ZERO) { total, value ->
            val row = value as JsonObject
            total.add(
                decimal(row.getValue("quantity"), "quantity")
                    .multiply(decimal(row.getValue("unit_price"), "unit_price")),
            )
        }.setScale(6, RoundingMode.HALF_UP)

    @ZtxRoute(method = "POST", path = "/api/v1/purchase-orders/:id/summary")
    fun summary(context: ApiContext): Future<JsonObject> {
        val id = context.pathParameters["id"]
            ?: return Future.failedFuture(IllegalArgumentException("缺少采购订单 ID"))
        return Future.succeededFuture(
            JsonObject()
                .put("purchaseOrderId", id)
                .put("note", context.body.getString("note"))
                .put("handler", "PurchaseOrder.summary"),
        )
    }

    private fun decimal(value: Any?, field: String): BigDecimal =
        try {
            BigDecimal(value.toString()).setScale(6, RoundingMode.HALF_UP)
        } catch (_: Exception) {
            throw DocumentValidationException("必须是有效数值", field, "INVALID_NUMBER")
        }
}

data class PurchaseOrderBusinessContext(
    val orderDate: LocalDate,
    val supplier: PurchaseOrderSupplier,
    val items: List<PurchaseOrderBusinessItem>,
    val currentOrderAmount: BigDecimal,
    val sourceRemainingQuantities: Map<String, BigDecimal>,
)

data class PurchaseOrderSupplier(
    val active: Boolean,
    val creditLimit: BigDecimal,
    val openPurchaseOrderAmount: BigDecimal,
    val unpaidInvoiceAmount: BigDecimal,
    val qualifications: List<SupplierQualification>,
)

data class SupplierQualification(
    val itemCategory: String,
    val validFrom: LocalDate,
    val validThrough: LocalDate,
)

data class PurchaseOrderBusinessItem(
    val itemCategory: String,
    val quantity: BigDecimal,
    val sourceApplicationLineId: String?,
)

class PurchaseOrderBusinessViolation(
    val field: String,
    val code: String,
    message: String,
) : IllegalArgumentException(message)

/**
 * 采购订单专属复杂业务校验。
 *
 * 字段级约束由 purchase_order.json 声明；
 * 这里保留需要跨字段、跨明细或跨单据组合判断的业务逻辑。
 */
object PurchaseOrderBusiness {
    fun validate(context: PurchaseOrderBusinessContext) {
        validateSupplier(context)
        validateSourceApplicationQuantities(context)
        validateSupplierCredit(context)
    }

    private fun validateSupplier(context: PurchaseOrderBusinessContext) {
        if (!context.supplier.active) {
            throw PurchaseOrderBusinessViolation("supplier", "SUPPLIER_INACTIVE", "供应商已停用")
        }

        context.items.forEachIndexed { index, item ->
            val qualified =
                context.supplier.qualifications.any { qualification ->
                    qualification.itemCategory == item.itemCategory &&
                        !context.orderDate.isBefore(qualification.validFrom) &&
                        !context.orderDate.isAfter(qualification.validThrough)
                }

            if (!qualified) {
                throw PurchaseOrderBusinessViolation(
                    "items[$index].item_category",
                    "SUPPLIER_NOT_QUALIFIED",
                    "供应商不具备该物料类别的有效采购资质",
                )
            }
        }
    }

    private fun validateSourceApplicationQuantities(context: PurchaseOrderBusinessContext) {
        val sourceQuantities =
            context.items.mapNotNull { item ->
                item.sourceApplicationLineId?.let { sourceLineId -> sourceLineId to item.quantity }
            }
        val quantitiesBySource =
            sourceQuantities
                .groupBy({ it.first }, { it.second })
                .mapValues { (_, quantities) ->
                    quantities.fold(BigDecimal.ZERO) { total, quantity -> total.add(quantity) }
                }

        quantitiesBySource.forEach { (sourceLineId, requestedQuantity) ->
            val remainingQuantity =
                context.sourceRemainingQuantities[sourceLineId]
                    ?: throw PurchaseOrderBusinessViolation(
                        "items",
                        "SOURCE_BALANCE_MISSING",
                        "找不到采购申请明细的剩余可转数量",
                    )

            if (requestedQuantity > remainingQuantity) {
                throw PurchaseOrderBusinessViolation(
                    "items",
                    "SOURCE_QUANTITY_EXCEEDED",
                    "采购订单数量超过采购申请明细的剩余可转数量",
                )
            }
        }
    }

    private fun validateSupplierCredit(context: PurchaseOrderBusinessContext) {
        val creditExposure =
            listOf(
                context.supplier.openPurchaseOrderAmount,
                context.supplier.unpaidInvoiceAmount,
                context.currentOrderAmount,
            ).fold(BigDecimal.ZERO) { total, amount -> total.add(amount) }

        if (creditExposure > context.supplier.creditLimit) {
            throw PurchaseOrderBusinessViolation(
                "supplier",
                "CREDIT_LIMIT_EXCEEDED",
                "本次订单将超过供应商信用额度",
            )
        }
    }
}
