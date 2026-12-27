package com.ztx.erp.runtime

import java.nio.file.Files
import java.nio.file.Path

/**
 * 开发环境从工作区 apps 目录读取 JSON，而不是从 Gradle 的旧 resources 输出目录读取。
 */
fun MetadataRegistry.Companion.loadFromDirectory(directory: Path): MetadataRegistry {
    val root = directory.toAbsolutePath().normalize()
    if (!Files.isDirectory(root)) {
        throw MetadataException("Metadata 目录不存在：$root", root.toString())
    }

    val resources = Files.walk(root).use { paths ->
        paths
            .filter { path ->
                val relative = root.relativize(path).toString().replace('\\', '/')
                Files.isRegularFile(path) && path.fileName.toString().endsWith(".json") && !relative.startsWith("platform/")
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
        throw MetadataException("Metadata 目录中没有 JSON 文件", root.toString())
    }
    return MetadataRegistry.fromResources(resources)
}
