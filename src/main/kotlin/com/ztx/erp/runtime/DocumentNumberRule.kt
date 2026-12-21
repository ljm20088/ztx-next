package com.ztx.erp.runtime

import io.vertx.core.json.JsonObject

data class DocumentNumberRule(
    val doctype: String,
    val numberField: String,
    val mode: String,
    val pattern: String?,
    val resetPeriod: String,
    val allowEditAfterCreate: Boolean,
) {
    fun toJson(): JsonObject =
        JsonObject()
            .put("doctype", doctype)
            .put("numberField", numberField)
            .put("mode", mode)
            .put("pattern", pattern)
            .put("resetPeriod", resetPeriod)
            .put("allowEditAfterCreate", allowEditAfterCreate)
}
