package com.ztx.erp.demo

/**
 * 演示数据只能显式运行在开发环境。
 *
 * 这里采用 fail-closed：profile 缺失、拼写错误或任何非 dev 值均拒绝执行。
 */
object DemoDatasetSafety {
    fun requireDevelopmentProfile(profile: String) {
        require(profile == "dev") {
            "演示数据任务仅允许在 ZTX_PROFILE=dev 的开发环境执行；当前 profile：$profile"
        }
    }
}
