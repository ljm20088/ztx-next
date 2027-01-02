package com.ztx.erp

import org.yaml.snakeyaml.Yaml

data class AppConfig(
    val profile: String,
    val applicationName: String,
    val serviceName: String,
    val httpPort: Int,
    val databaseHost: String,
    val databasePort: Int,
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

        internal fun resolveDatabasePassword(
            profile: String,
            environmentPassword: String?,
            yamlPassword: String?,
        ): String {
            if (profile == "prod") {
                return environmentPassword?.takeIf { it.isNotBlank() }
                    ?: error("生产环境必须通过 DATABASE_PASSWORD 提供非空数据库密码")
            }
            if (environmentPassword != null) {
                require(environmentPassword.isNotBlank()) { "DATABASE_PASSWORD 不能为空" }
                return environmentPassword
            }
            return yamlPassword?.takeIf { it.isNotBlank() }
                ?: error("缺少 database.password；生产环境请通过 DATABASE_PASSWORD 注入")
        }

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

            // 普通连接参数统一来自 YAML；生产环境密码必须由部署环境显式注入。
            val databasePassword = resolveDatabasePassword(
                profile = profile,
                environmentPassword = environment["DATABASE_PASSWORD"],
                yamlPassword = database["password"]?.toString(),
            )

            val platformDatabaseName = platformDatabase["name"]?.toString()
                ?: error("配置项缺失：platform-database.name")
            require(platformDatabaseName.matches(Regex("[a-z][a-z0-9_]{0,62}"))) {
                "平台控制面数据库名只能包含小写字母、数字和下划线，且以字母开头"
            }
            require(platformDatabaseName != "postgres") {
                "平台控制面数据库不能使用 PostgreSQL maintenance database：postgres"
            }

            return AppConfig(
                profile = profile,
                applicationName = application["name"]?.toString() ?: "ZTX ERP",
                serviceName = "ztx-erp",
                httpPort = (server["port"]?.toString() ?: error("配置项缺失：server.port")).toInt(),
                databaseHost = database["host"]?.toString() ?: error("配置项缺失：database.host"),
                databasePort = (database["port"]?.toString() ?: error("配置项缺失：database.port")).toInt(),
                platformDatabaseName = platformDatabaseName,
                databaseUser = database["user"]?.toString() ?: error("配置项缺失：database.user"),
                databasePassword = databasePassword,
                flywayMode = environment["ZTX_FLYWAY_MODE"]
                    ?: schema["flyway-mode"]?.toString()
                    ?: if (profile == "prod") "validate" else "migrate",
                schemaSyncMode = environment["ZTX_SCHEMA_SYNC_MODE"]
                    ?: schema["sync-mode"]?.toString()
                    ?: if (profile == "prod") "validate" else "apply",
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
