package com.ztx.erp.purchase.purchaseorder

import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate

class PurchaseOrderBusinessLogicTest {
    // 场景：供应商资质、来源数量和信用额度均满足要求时允许采购订单
    @Test
    fun `有效的跨单据采购订单通过业务校验`() {
        // Given：供应商启用且资质有效，来源数量和信用额度均充足
        val context = validContext()

        // When：执行采购订单复杂业务校验
        // Then：不应抛出业务异常
        assertDoesNotThrow { PurchaseOrderBusiness.validate(context) }
    }

    // 场景：供应商停用时拒绝采购订单
    @Test
    fun `停用供应商不能创建采购订单`() {
        // Given：供应商已停用
        val base = validContext()
        val context = base.copy(supplier = base.supplier.copy(active = false))

        // When：执行采购订单复杂业务校验
        val failure =
            assertThrows(PurchaseOrderBusinessViolation::class.java) {
                PurchaseOrderBusiness.validate(context)
            }

        // Then：错误应定位到供应商
        assertEquals("supplier", failure.field)
        assertEquals("SUPPLIER_INACTIVE", failure.code)
    }

    // 场景：采购日期不在供应商物料类别资质有效期内时拒绝订单
    @Test
    fun `供应商物料类别资质过期时拒绝采购订单`() {
        // Given：供应商对第二种物料类别的资质已过期
        val base = validContext()
        val context =
            base.copy(
                supplier =
                    base.supplier.copy(
                        qualifications =
                            listOf(
                                SupplierQualification(
                                    "ELECTRICAL",
                                    LocalDate.parse("2026-01-01"),
                                    LocalDate.parse("2026-12-31"),
                                ),
                                SupplierQualification(
                                    "MECHANICAL",
                                    LocalDate.parse("2026-01-01"),
                                    LocalDate.parse("2026-11-30"),
                                ),
                            ),
                    ),
            )

        // When：执行采购订单复杂业务校验
        val failure =
            assertThrows(PurchaseOrderBusinessViolation::class.java) {
                PurchaseOrderBusiness.validate(context)
            }

        // Then：错误应定位到缺少有效资质的订单明细
        assertEquals("items[1].item_category", failure.field)
        assertEquals("SUPPLIER_NOT_QUALIFIED", failure.code)
    }

    // 场景：多个订单明细引用同一申请明细时按累计数量控制
    @Test
    fun `同一采购申请明细的累计采购数量不能超额`() {
        // Given：两个订单行各自未超额，但合计数量超过来源剩余数量
        val context =
            validContext().copy(
                items =
                    listOf(
                        PurchaseOrderBusinessItem("ELECTRICAL", BigDecimal("6"), "source-1"),
                        PurchaseOrderBusinessItem("MECHANICAL", BigDecimal("5"), "source-1"),
                    ),
            )

        // When：执行采购订单复杂业务校验
        val failure =
            assertThrows(PurchaseOrderBusinessViolation::class.java) {
                PurchaseOrderBusiness.validate(context)
            }

        // Then：应按来源明细聚合后拒绝
        assertEquals("SOURCE_QUANTITY_EXCEEDED", failure.code)
    }

    // 场景：找不到来源申请明细剩余数量时拒绝订单
    @Test
    fun `缺少来源申请明细余额时拒绝采购订单`() {
        // Given：订单引用了不存在于余额快照中的采购申请明细
        val context = validContext().copy(sourceRemainingQuantities = emptyMap())

        // When：执行采购订单复杂业务校验
        val failure =
            assertThrows(PurchaseOrderBusinessViolation::class.java) {
                PurchaseOrderBusiness.validate(context)
            }

        // Then：应返回明确的来源余额缺失错误
        assertEquals("SOURCE_BALANCE_MISSING", failure.code)
    }

    // 场景：未结采购订单、未付发票和当前订单合计不能超过供应商信用额度
    @Test
    fun `组合信用敞口超过供应商额度时拒绝采购订单`() {
        // Given：三类金额合计超过供应商信用额度
        val base = validContext()
        val context = base.copy(supplier = base.supplier.copy(creditLimit = BigDecimal("4999")))

        // When：执行采购订单复杂业务校验
        val failure =
            assertThrows(PurchaseOrderBusinessViolation::class.java) {
                PurchaseOrderBusiness.validate(context)
            }

        // Then：应返回信用额度超限错误
        assertEquals("supplier", failure.field)
        assertEquals("CREDIT_LIMIT_EXCEEDED", failure.code)
    }

    private fun validContext() =
        PurchaseOrderBusinessContext(
            orderDate = LocalDate.parse("2026-12-01"),
            supplier =
                PurchaseOrderSupplier(
                    active = true,
                    creditLimit = BigDecimal("10000"),
                    openPurchaseOrderAmount = BigDecimal("1000"),
                    unpaidInvoiceAmount = BigDecimal("2000"),
                    qualifications =
                        listOf(
                            SupplierQualification(
                                "ELECTRICAL",
                                LocalDate.parse("2026-01-01"),
                                LocalDate.parse("2026-12-31"),
                            ),
                            SupplierQualification(
                                "MECHANICAL",
                                LocalDate.parse("2026-01-01"),
                                LocalDate.parse("2026-12-31"),
                            ),
                        ),
                ),
            items =
                listOf(
                    PurchaseOrderBusinessItem("ELECTRICAL", BigDecimal("6"), "source-1"),
                    PurchaseOrderBusinessItem("MECHANICAL", BigDecimal("4"), "source-1"),
                ),
            currentOrderAmount = BigDecimal("2000"),
            sourceRemainingQuantities = mapOf("source-1" to BigDecimal("10")),
        )
}
