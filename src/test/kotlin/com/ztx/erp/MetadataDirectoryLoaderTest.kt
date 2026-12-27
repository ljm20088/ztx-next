package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.loadFromDirectory
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Files

class MetadataDirectoryLoaderTest {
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
            """{"doctype":"Platform Tenant","table":"platform.tenant","fields":[{"name":"code","type":"Text"}]}""",
        )

        try {
            // When：直接从文件系统加载，而不是读取旧的 build/resources 输出。
            val registry = MetadataRegistry.loadFromDirectory(directory)

            // Then：两个 DocType 均进入同一份经过校验的 Registry。
            assertEquals(setOf("Purchase Order", "Supplier"), registry.all().map { it.doctype }.toSet())
        } finally {
            Files.walk(directory).use { paths ->
                paths.sorted(java.util.Comparator.reverseOrder()).forEach(Files::deleteIfExists)
            }
        }
    }
}
