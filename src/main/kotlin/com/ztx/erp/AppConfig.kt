package com.ztx.erp

import org.yaml.snakeyaml.Yaml

data class AppConfig(
    val profile: String,
    val applicationName: String,
    val serviceName: String,
    val httpPort: Int,
    val databaseHost: String,
    val databasePort: Int,
    val databaseName: String,
    val databaseUser: String,
    val databasePassword: String,
) {
    companion object {
        fun load(): AppConfig = load(System.getenv())

        internal fun load(environment: Map<String, String>): AppConfig {
            val defaults = readYaml("/application.yaml")
            val profile =
                environment["ZTX_PROFILE"]
                    ?: section(defaults, "application")["default-profile"]?.toString()
                    ?: "dev"
            require(profile.matches(Regex("[a-z0-9_-]+"))) { "无效的运行场景标识：$profile" }

            val profileConfig = readYaml("/application-$profile.yaml")
            val application = mergeSections(section(defaults, "application"), section(profileConfig, "application"))
            val server = mergeSections(section(defaults, "server"), section(profileConfig, "server"))
            val database = mergeSections(section(defaults, "database"), section(profileConfig, "database"))

            // 环境变量覆盖集中在配置入口，业务代码不直接读取进程环境。
            fun configured(
                name: String,
                value: Any?,
            ): String = environment[name] ?: value?.toString() ?: error("配置项缺失：$name")

            return AppConfig(
                profile = profile,
                applicationName = application["name"]?.toString() ?: "ZTX ERP",
                serviceName = "ztx-erp",
                httpPort = configured("ZTX_HTTP_PORT", server["port"]).toInt(),
                databaseHost = configured("POSTGRES_HOST", database["host"]),
                databasePort = configured("POSTGRES_PORT", database["port"]).toInt(),
                databaseName = configured("POSTGRES_DB", database["name"]),
                databaseUser = configured("POSTGRES_USER", database["user"]),
                databasePassword = configured("POSTGRES_PASSWORD", database["password"]),
            )
        }

        private fun readYaml(path: String): Map<String, Any> {
            val resource = AppConfig::class.java.getResourceAsStream(path) ?: error("缺少配置文件：$path")
            return resource.use { input ->
                @Suppress("UNCHECKED_CAST")
                Yaml().load<Map<String, Any>>(input) ?: emptyMap()
            }
        }

        private fun section(
            config: Map<String, Any>?,
            name: String,
        ): Map<String, Any> {
            @Suppress("UNCHECKED_CAST")
            return config?.get(name) as? Map<String, Any> ?: emptyMap()
        }

        private fun mergeSections(vararg sections: Map<String, Any>): Map<String, Any> =
            sections.fold(mutableMapOf()) { merged, section -> merged.apply { putAll(section) } }
    }
}
