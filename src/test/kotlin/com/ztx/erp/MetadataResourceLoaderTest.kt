package com.ztx.erp

import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataResourceLoader
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.util.jar.Attributes
import java.util.jar.JarEntry
import java.util.jar.JarOutputStream
import java.util.jar.Manifest
import java.net.URLClassLoader

class MetadataResourceLoaderTest {
    @Test
    fun `JAR 中的 apps JSON 元数据应自动发现`() {
        val jarPath = Files.createTempFile("ztx-metadata", ".jar")
        val manifest =
            Manifest().apply {
                mainAttributes[Attributes.Name.MANIFEST_VERSION] = "1.0"
            }

        try {
            JarOutputStream(Files.newOutputStream(jarPath), manifest).use { jar ->
                listOf("apps/", "apps/custom/", "apps/platform/", "apps/platform/tenant/").forEach { directory ->
                    jar.putNextEntry(JarEntry(directory))
                    jar.closeEntry()
                }
                jar.putNextEntry(JarEntry("apps/custom/sample.json"))
                jar.write("""{"doctype":"Sample","name":"sample"}""".toByteArray())
                jar.closeEntry()
                jar.putNextEntry(JarEntry("apps/platform/tenant/tenant.json"))
                jar.write("""{"doctype":"Platform Tenant","table":"platform.tenant","fields":[{"name":"code","type":"Text"}]}""".toByteArray())
                jar.closeEntry()
            }

            URLClassLoader(arrayOf(jarPath.toUri().toURL()), ClassLoader.getPlatformClassLoader()).use { loader ->
                val discovered = MetadataResourceLoader.discover(loader)

                assertEquals(1, discovered.size)
                assertTrue(discovered.single().first.contains("apps/custom/sample.json"))
                assertEquals("Sample", discovered.single().second.getString("doctype"))
            }
        } finally {
            Files.deleteIfExists(jarPath)
        }
    }
    @Test
    fun `无效 JSON 元数据应报告资源路径`() {
        val failure = assertThrows(MetadataException::class.java) {
            MetadataResourceLoader.parse("apps/broken/doctype.json", "{")
        }

        assertTrue(failure.message!!.contains("apps/broken/doctype.json"))
    }

}
