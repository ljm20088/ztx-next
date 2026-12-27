package com.ztx.erp.runtime

import io.vertx.core.json.JsonObject
import java.net.JarURLConnection
import java.nio.file.Files
import java.nio.file.Paths

/**
 * 只负责发现并读取 classpath 中的 DocType JSON 资源。
 * 元数据语义解析、父子关系解析和校验由 MetadataRegistry 负责。
 */
internal object MetadataResourceLoader {
    private const val MODULE_RESOURCE_ROOT = "apps"

    fun discover(classLoader: ClassLoader): List<Pair<String, JsonObject>> =
        discover(classLoader, DocumentScope.TENANT)

    fun discoverPlatform(classLoader: ClassLoader): List<Pair<String, JsonObject>> =
        discover(classLoader, DocumentScope.PLATFORM)

    private fun discover(classLoader: ClassLoader, scope: DocumentScope): List<Pair<String, JsonObject>> {
        val discovered = linkedMapOf<String, JsonObject>()
        val scannedDirectories = mutableSetOf<String>()
        val scannedJars = mutableSetOf<String>()
        val roots =
            sequenceOf(
                classLoader.getResources(MODULE_RESOURCE_ROOT),
                classLoader.getResources(MODULE_RESOURCE_ROOT + "/"),
                classLoader.getResources("META-INF/MANIFEST.MF"),
            )
        roots.forEach { resources ->
            while (resources.hasMoreElements()) {
                val root = resources.nextElement()
                when (root.protocol) {
                    "file" -> {
                        val directory = Paths.get(root.toURI())
                        val directoryKey = directory.toAbsolutePath().normalize().toString()
                        if (
                            Files.isDirectory(directory) &&
                            directory.fileName.toString() == MODULE_RESOURCE_ROOT &&
                            scannedDirectories.add(directoryKey)
                        ) {
                            val stream = Files.walk(directory)
                            try {
                                val iterator = stream.iterator()
                                while (iterator.hasNext()) {
                                    val file = iterator.next()
                                    if (Files.isRegularFile(file) && file.fileName.toString().endsWith(".json")) {
                                        val relative = directory.relativize(file).toString().replace('\\', '/')
                                        if ((scope == DocumentScope.PLATFORM) != relative.startsWith("platform/")) continue
                                        val resourcePath = directoryKey + "!/" + relative
                                        discovered[resourcePath] =
                                            parse(resourcePath, Files.readString(file))
                                    }
                                }
                            } finally {
                                stream.close()
                            }
                        }
                    }
                    "jar" -> {
                        val connection = root.openConnection() as JarURLConnection
                        connection.useCaches = false
                        val jarKey = connection.jarFileURL.toExternalForm()
                        if (scannedJars.add(jarKey)) {
                            val jar = connection.jarFile
                            try {
                                val entries = jar.entries()
                                while (entries.hasMoreElements()) {
                                    val entry = entries.nextElement()
                                    if (entry.isDirectory) continue
                                    if (!entry.name.startsWith(MODULE_RESOURCE_ROOT + "/")) continue
                                    if (!entry.name.endsWith(".json")) continue
                                    if ((scope == DocumentScope.PLATFORM) != entry.name.startsWith("apps/platform/")) continue
                                    val resourcePath = jarKey + "!/" + entry.name
                                    val content = jar.getInputStream(entry).bufferedReader().use { it.readText() }
                                    discovered[resourcePath] = parse(resourcePath, content)
                                }
                            } finally {
                                jar.close()
                            }
                        }
                    }
                }
            }
        }
        return discovered.toSortedMap().map { it.key to it.value }
    }

    fun parse(
        path: String,
        content: String,
    ): JsonObject =
        try {
            JsonObject(content)
        } catch (failure: Exception) {
            throw MetadataException("元数据 JSON 格式无效", path)
        }
}
