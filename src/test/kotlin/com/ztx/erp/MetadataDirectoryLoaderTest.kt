package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.loadFromDirectory
import com.ztx.erp.runtime.loadPlatformFromDirectory
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.DocumentScope
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Files

class MetadataDirectoryLoaderTest {
    // 场景：从工作区 apps 目录递归发现所有层级的 DocType JSON。
    @Test
    fun loadsAllDocTypeJsonFilesRecursivelyFromTheWorkspaceDirectory() {
        // Given：工作区 apps 目录中存在多个层级的 DocType JSON。
        val directory = Files.createTempDirectory("ztx-metadata-directory")
        val purchase = directory.resolve("purchase")
        val supplier = directory.resolve("masterdata/supplier")
        val platform = directory.resolve("platform/tenant")
        Files.createDirectories(purchase)
        Files.createDirectories(supplier)
        Files.createDirectories(platform)
        Files.writeString(
            purchase.resolve("purchase_order.json"),
            """{"doctype":"Purchase Order","table":"pur.purchase_order","fields":[{"name":"subject","type":"Text"}]}""",
        )
        Files.writeString(
            supplier.resolve("supplier.json"),
            """{"doctype":"Supplier","table":"md.supplier","fields":[{"name":"supplier_name","type":"Text"}]}""",
        )

        Files.writeString(
            platform.resolve("tenant.json"),
            """{"doctype":"Platform Tenant","scope":"platform","table":"platform.tenant","fields":[{"name":"tenant_code","type":"Text"}]}""",
        )

        try {
            // When：直接从文件系统加载，而不是读取旧的 build/resources 输出。
            val registry = MetadataRegistry.loadFromDirectory(directory)

            // Then：企业 Registry 不包含平台目录中的 DocType。
            assertEquals(setOf("Purchase Order", "Supplier"), registry.all().map { it.doctype }.toSet())

            // When：通过显式平台入口加载同一目录。
            val platformRegistry = MetadataRegistry.loadPlatformFromDirectory(directory)

            // Then：平台 Registry 只包含平台 DocType。
            assertEquals(setOf("Platform Tenant"), platformRegistry.all().map { it.doctype }.toSet())
            assertEquals(DocumentScope.PLATFORM, platformRegistry.scope())

            // When：企业加载入口遇到声明为 PLATFORM 的企业目录文件。
            val invalidTenant = directory.resolve("purchase/invalid_platform.json")
            Files.writeString(
                invalidTenant,
                """{"doctype":"Invalid Platform","scope":"platform","table":"platform.invalid","fields":[{"name":"code","type":"Text"}]}""",
            )

            // Then：加载器拒绝目录与 scope 不匹配的元数据。
            org.junit.jupiter.api.Assertions.assertThrows(MetadataException::class.java) {
                MetadataRegistry.loadFromDirectory(directory)
            }
        } finally {
            Files.walk(directory).use { paths ->
                paths.sorted(java.util.Comparator.reverseOrder()).forEach(Files::deleteIfExists)
            }
        }
    }
}
