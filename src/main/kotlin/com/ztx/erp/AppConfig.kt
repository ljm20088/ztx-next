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
    val platformDatabaseName: String,
    val databaseUser: String,
    val databasePassword: String,
    val flywayMode: String,
    val schemaSyncMode: String,
    val metadataHotReloadEnabled: Boolean,
    val metadataDirectory: String,
    val mfaEncryptionKey: String,
    val secureCookies: Boolean,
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
            val platformDatabase = mergeSections(
                section(defaults, "platform-database"),
                section(profileConfig, "platform-database"),
            )
            val schema = mergeSections(section(defaults, "schema"), section(profileConfig, "schema"))
            val metadata = mergeSections(section(defaults, "metadata"), section(profileConfig, "metadata"))
            val security = mergeSections(section(defaults, "security"), section(profileConfig, "security"))
            val metadataHotReloadRequested = when (val value = metadata["hot-reload"]) {
                null -> false
                is Boolean -> value
                else -> value.toString().toBooleanStrictOrNull()
                    ?: error("metadata.hot-reload 必须是布尔值")
            }
            val metadataDirectory = metadata["directory"]?.toString() ?: "apps"
            require(metadataDirectory.isNotBlank()) { "metadata.directory 不能为空" }
            val secureCookies = when (val value = security["secure-cookies"]) {
                null -> profile == "prod"
                is Boolean -> value
                else -> value.toString().toBooleanStrictOrNull()
                    ?: error("security.secure-cookies 必须是布尔值")
            }
            val mfaEncryptionKey = environment["ZTX_MFA_ENCRYPTION_KEY"]
                ?: security["mfa-encryption-key"]?.toString().orEmpty()

            // 环境变量覆盖集中在配置入口，业务代码不直接读取进程环境。
            fun configured(
                name: String,
                value: Any?,
            ): String = environment[name] ?: value?.toString() ?: error("配置项缺失：$name")

            val databaseName = configured("POSTGRES_DB", database["name"])
            val platformDatabaseName = configured("ZTX_PLATFORM_POSTGRES_DB", platformDatabase["name"])
            require(platformDatabaseName.matches(Regex("[a-z][a-z0-9_]{0,62}"))) {
                "平台控制面数据库名只能包含小写字母、数字和下划线，且以字母开头"
            }
            require(platformDatabaseName != databaseName) {
                "平台控制面数据库必须与业务数据库分离，不能使用同一个数据库"
            }

            return AppConfig(
                profile = profile,
                applicationName = application["name"]?.toString() ?: "ZTX ERP",
                serviceName = "ztx-erp",
                httpPort = configured("ZTX_HTTP_PORT", server["port"]).toInt(),
                databaseHost = configured("POSTGRES_HOST", database["host"]),
                databasePort = configured("POSTGRES_PORT", database["port"]).toInt(),
                databaseName = databaseName,
                platformDatabaseName = platformDatabaseName,
                databaseUser = configured("POSTGRES_USER", database["user"]),
                databasePassword = configured("POSTGRES_PASSWORD", database["password"]),
                flywayMode = configured("ZTX_FLYWAY_MODE", schema["flyway-mode"] ?: if (profile == "prod") "validate" else "migrate"),
                schemaSyncMode = configured("ZTX_SCHEMA_SYNC_MODE", schema["sync-mode"] ?: if (profile == "prod") "validate" else "apply"),
                metadataHotReloadEnabled = profile == "dev" && metadataHotReloadRequested,
                metadataDirectory = metadataDirectory,
                mfaEncryptionKey = mfaEncryptionKey,
                secureCookies = secureCookies,
            ).also { config ->
                require(config.flywayMode in setOf("migrate", "validate")) { "ZTX_FLYWAY_MODE 只能是 migrate 或 validate" }
                require(config.schemaSyncMode in setOf("apply", "validate", "plan")) { "ZTX_SCHEMA_SYNC_MODE 只能是 apply、validate 或 plan" }
            }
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
