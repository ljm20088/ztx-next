package com.ztx.erp.runtime

import java.nio.file.Files
import java.nio.file.Path

/**
 * 开发环境从工作区 apps 目录读取 JSON，而不是从 Gradle 的旧 resources 输出目录读取。
 * 企业与平台元数据使用显式、互斥的加载入口。
 */
fun MetadataRegistry.Companion.loadFromDirectory(directory: Path): MetadataRegistry =
    loadMetadataFromDirectory(directory, DocumentScope.TENANT)

fun MetadataRegistry.Companion.loadPlatformFromDirectory(directory: Path): MetadataRegistry =
    loadMetadataFromDirectory(directory, DocumentScope.PLATFORM)

private fun loadMetadataFromDirectory(directory: Path, scope: DocumentScope): MetadataRegistry {
    val root = directory.toAbsolutePath().normalize()
    if (!Files.isDirectory(root)) {
        throw MetadataException("Metadata 目录不存在：$root", root.toString())
    }

    val resources = Files.walk(root).use { paths ->
        paths
            .filter { path ->
                val relative = root.relativize(path).toString().replace('\\', '/')
                val isPlatform = relative.startsWith("platform/")
                Files.isRegularFile(path) &&
                    path.fileName.toString().endsWith(".json") &&
                    (scope == DocumentScope.PLATFORM) == isPlatform
            }
            .sorted()
            .map { file ->
                val relative = root.relativize(file).toString().replace('\\', '/')
                val resourcePath = (root.fileName?.toString()?.takeIf { it.isNotBlank() } ?: "apps") + "/" + relative
                resourcePath to MetadataResourceLoader.parse(resourcePath, Files.readString(file))
            }
            .toList()
    }
    if (resources.isEmpty()) {
        val scopeLabel = if (scope == DocumentScope.PLATFORM) "平台" else "企业"
        throw MetadataException("Metadata 目录中没有 $scopeLabel DocType JSON 文件", root.toString())
    }
    return MetadataRegistry.fromResources(resources, scope)
}
