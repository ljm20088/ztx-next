package com.ztx.erp.purchase.purchaseorder

import java.math.BigDecimal
import java.time.LocalDate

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
 * 常规字段校验和金额计算由 purchase_order.json 声明；
 * 这里只保留需要跨字段、跨明细或跨单据组合判断的业务逻辑。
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
