package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.net.JarURLConnection
import java.nio.file.Files
import java.nio.file.Paths

data class FieldDefinition(
    val name: String,
    val label: String,
    val type: String,
    val required: Boolean = false,
    val target: String? = null,
    val options: List<String> = emptyList(),
    val readOnly: Boolean = false,
)

data class ChildDefinition(
    val doctype: String,
    val name: String,
    val label: String,
    val table: String,
    val fields: List<FieldDefinition>,
)

data class DocumentRuleDefinition(
    val event: String,
    val type: String,
    val config: JsonObject,
)

data class DocumentDefinition(
    val doctype: String,
    val name: String,
    val version: Int,
    val table: String,
    val fields: List<FieldDefinition>,
    val children: List<ChildDefinition>,
    val listFields: List<String>,
    val displayField: String? = null,
    val module: String = "",
    val rules: List<DocumentRuleDefinition> = emptyList(),
    val isChild: Boolean = false,
    val parent: String? = null,
    val parentField: String? = null,
) {
    fun field(name: String): FieldDefinition? = fields.firstOrNull { it.name == name }
}

class MetadataException(
    message: String,
    val location: String,
) : IllegalArgumentException("$location: $message")

class MetadataRegistry private constructor(
    private val definitions: Map<String, DocumentDefinition>,
    private val rawDefinitions: Map<String, JsonObject>,
    private val referenceTargets: Set<String>,
    private val allDocTypes: Set<String>,
) {
    fun get(name: String): DocumentDefinition =
        definitions[name] ?: definitions.values.firstOrNull { it.name == name }
            ?: throw MetadataException("未知 DocType：$name", "doctype")

    fun all(): Collection<DocumentDefinition> = definitions.values

    fun externalReferenceTargets(): Set<String> = referenceTargets - allDocTypes

    fun raw(name: String): JsonObject {
        val definition = get(name)
        val metadata = rawDefinitions.getValue(definition.doctype).copy()
        if (definition.children.isNotEmpty()) {
            val childMetadata = JsonArray()
            definition.children.forEach { child ->
                val childJson =
                    rawDefinitions[child.doctype]?.copy()
                        ?: JsonObject()
                            .put("doctype", child.doctype)
                            .put("name", child.name)
                            .put("table", child.table)
                            .put("fields", JsonArray())
                childMetadata.add(childJson.put("parentField", child.name))
            }
            metadata.put("children", childMetadata)
        }
        return metadata
    }

    companion object {
        private val supportedTypes =
            setOf("Text", "Link", "Date", "Select", "Money", "Quantity", "Decimal", "Table")

        private const val MODULE_RESOURCE_ROOT = "apps"

        fun loadAll(classLoader: ClassLoader = Thread.currentThread().contextClassLoader): MetadataRegistry {
            val resources = discoverMetadataResources(classLoader)
            if (resources.isEmpty()) {
                throw MetadataException("没有发现 DocType 元数据资源", MODULE_RESOURCE_ROOT)
            }
            return fromResources(resources)
        }

        internal fun discoverMetadataResources(classLoader: ClassLoader): List<Pair<String, JsonObject>> {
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
                                        val path = iterator.next()
                                        if (Files.isRegularFile(path) && path.fileName.toString().endsWith(".json")) {
                                            val relative = directory.relativize(path).toString().replace('\\', '/')
                                            val resourcePath = directoryKey + "!/" + relative
                                            discovered[resourcePath] =
                                                parseMetadataResource(resourcePath, Files.readString(path))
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
                                        val resourcePath = jarKey + "!/" + entry.name
                                        val content = jar.getInputStream(entry).bufferedReader().use { it.readText() }
                                        discovered[resourcePath] = parseMetadataResource(resourcePath, content)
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

        internal fun parseMetadataResource(
            path: String,
            content: String,
        ): JsonObject =
            try {
                JsonObject(content)
            } catch (failure: Exception) {
                throw MetadataException("元数据 JSON 格式无效", path)
            }

        fun from(json: JsonObject): MetadataRegistry = fromAll(listOf(json))

        fun fromAll(jsonDocuments: List<JsonObject>): MetadataRegistry {
            val resources = jsonDocuments.mapIndexed { index, json -> "metadata[" + index + "]" to json }
            return fromResources(resources)
        }

        fun fromResources(resources: List<Pair<String, JsonObject>>): MetadataRegistry {
            require(resources.isNotEmpty()) { "至少需要注册一个 DocType" }
            val parsed =
                resources.map { (path, json) ->
                    try {
                        parse(json)
                    } catch (failure: MetadataException) {
                        throw MetadataException(failure.message ?: "元数据无效", path + ":" + failure.location)
                    }
                }
            val duplicate = parsed.groupBy { it.doctype }.entries.firstOrNull { it.value.size > 1 }
            if (duplicate != null) {
                val paths = resources.filter { it.second.getString("doctype") == duplicate.key }.joinToString { it.first }
                throw MetadataException("DocType 重复注册：" + duplicate.key + "，资源：" + paths, "doctype")
            }

            val duplicateName = parsed.groupBy { it.name }.entries.firstOrNull { it.value.size > 1 }
            if (duplicateName != null) {
                val paths = resources.filter { it.second.getString("name") == duplicateName.key }.joinToString { it.first }
                throw MetadataException("元数据名称重复：" + duplicateName.key + "，资源：" + paths, "name")
            }
            val childDefinitions = parsed.filter { it.isChild }
            val rootDefinitions = parsed.filterNot { it.isChild }
            val rootByDoctype = rootDefinitions.associateBy { it.doctype }
            childDefinitions.forEachIndexed { index, child ->
                if (!child.name.matches(Regex("[a-z][a-z0-9_]*"))) {
                    throw MetadataException("子表元数据名称不合法", "metadata[$index].name")
                }
                if (!child.table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                    throw MetadataException("子表表名必须使用 schema.table 格式", "metadata[$index].table")
                }
                if (child.children.isNotEmpty()) {
                    throw MetadataException("子表 DocType 不支持再定义嵌套子表", "metadata[$index].children")
                }
                val parentName =
                    child.parent
                        ?: throw MetadataException("子表 DocType 缺少 parent", "metadata[$index].parent")
                val parentField =
                    child.parentField
                        ?: throw MetadataException("子表 DocType 缺少 parentField", "metadata[$index].parentField")
                val parent =
                    rootByDoctype[parentName]
                        ?: throw MetadataException("子表引用的父 DocType 不存在：$parentName", "metadata[$index].parent")
                if (parent.fields.none { it.type == "Table" && it.name == parentField && it.target == child.doctype }) {
                    throw MetadataException(
                        "父 DocType 的 Table 字段必须引用子表 DocType ${child.doctype}",
                        "metadata[$index].parentField",
                    )
                }
            }
            val resolvedRoots =
                rootDefinitions.map { parent ->
                    val childTables =
                        childDefinitions
                            .filter { it.parent == parent.doctype }
                            .map { child ->
                                ChildDefinition(
                                    doctype = child.doctype,
                                    name = child.parentField!!,
                                    label = child.parentField,
                                    table = child.table,
                                    fields = child.fields,
                                )
                            }
                    parent.copy(children = parent.children + childTables)
                }
            val targets =
                resources
                    .flatMap { (_, json) ->
                        json.getJsonArray("referenceTargets")?.map { it.toString() } ?: emptyList()
                    }.toSet()
            val raw = resources.associate { (_, json) -> json.getString("doctype")!! to json.copy() }
            return MetadataRegistry(
                resolvedRoots.associateBy { it.doctype },
                raw,
                targets,
                parsed.map { it.doctype }.toSet(),
            ).also { it.validate() }
        }

        fun parse(json: JsonObject): DocumentDefinition {
            val fields = parseFields(json.getJsonArray("fields"), "fields")
            val children =
                json.getJsonArray("children")?.mapIndexed { index, value ->
                    val child =
                        value as? JsonObject
                            ?: throw MetadataException("子表定义必须是对象", "children[$index]")
                    val name =
                        child.getString("name")
                            ?: throw MetadataException("缺少子表名称", "children[$index].name")
                    ChildDefinition(
                        doctype = child.getString("doctype") ?: name,
                        name = name,
                        label = child.getString("label") ?: name,
                        table =
                            child.getString("table")
                                ?: throw MetadataException("缺少数据库表映射", "children[$index].table"),
                        fields = parseFields(child.getJsonArray("fields"), "children[$index].fields"),
                    )
                } ?: emptyList()
            val views = json.getJsonObject("views")
            val listFields =
                views?.getJsonObject("list")?.getJsonArray("fields")?.map { it.toString() } ?: emptyList()
            val formFields =
                views?.getJsonObject("form")?.getJsonArray("sections")?.flatMap { section ->
                    (section as JsonObject).getJsonArray("fields")?.map { it.toString() } ?: emptyList()
                } ?: emptyList()
            return DocumentDefinition(
                doctype = json.getString("doctype") ?: throw MetadataException("缺少 DocType", "doctype"),
                name = json.getString("name") ?: throw MetadataException("缺少元数据名称", "name"),
                version = json.getInteger("version") ?: 1,
                table = json.getString("table") ?: throw MetadataException("缺少主表映射", "table"),
                fields = fields,
                children = children,
                listFields = (listFields + formFields).distinct(),
                displayField = json.getString("displayField"),
                module = json.getString("module") ?: "",
                rules = parseRules(json.getJsonArray("rules")),
                isChild = json.getBoolean("isChild") ?: false,
                parent = json.getString("parent"),
                parentField = json.getString("parentField"),
            )
        }

        private fun parseRules(array: JsonArray?): List<DocumentRuleDefinition> =
            array?.mapIndexed { index, value ->
                val rule =
                    value as? JsonObject
                        ?: throw MetadataException("规则定义必须是对象", "rules[$index]")
                DocumentRuleDefinition(
                    event = rule.getString("event") ?: "beforeSave",
                    type =
                        rule.getString("type")
                            ?: throw MetadataException("缺少规则类型", "rules[$index].type"),
                    config = rule.copy(),
                )
            } ?: emptyList()

        private fun parseFields(
            array: JsonArray?,
            location: String,
        ): List<FieldDefinition> =
            array?.mapIndexed { index, value ->
                val field =
                    value as? JsonObject
                        ?: throw MetadataException("字段定义必须是对象", "$location[$index]")
                val name = field.getString("name") ?: throw MetadataException("缺少字段名称", "$location[$index].name")
                FieldDefinition(
                    name = name,
                    label = field.getString("label") ?: name,
                    type = field.getString("type") ?: throw MetadataException("缺少字段类型", "$location[$index].type"),
                    required = field.getBoolean("required") ?: false,
                    target = field.getString("target"),
                    options = field.getJsonArray("options")?.map { it.toString() } ?: emptyList(),
                    readOnly = field.getBoolean("readOnly") ?: false,
                )
            } ?: emptyList()
    }

    fun validate() {
        definitions.values.forEach { definition ->
            if (!definition.name.matches(Regex("[a-z][a-z0-9_]*"))) {
                throw MetadataException("元数据名称不合法", "name")
            }
            if (!definition.table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                throw MetadataException("表名必须使用 schema.table 格式", "table")
            }
            definition.displayField?.let { displayField ->
                val field =
                    definition.field(displayField)
                        ?: throw MetadataException("展示字段未定义", "displayField")
                if (field.type != "Text") {
                    throw MetadataException("展示字段必须是 Text 类型", "displayField")
                }
            }
            validateFields(definition.fields, "fields")
            val childNames = definition.children.map { it.name }.toSet()
            if (childNames.size != definition.children.size) {
                throw MetadataException("子表名称重复", "children")
            }
            definition.children.forEachIndexed { index, child ->
                if (!child.table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                    throw MetadataException("表名必须使用 schema.table 格式", "children[$index].table")
                }
                validateFields(child.fields, "children[$index].fields")
                validateLinks(child.fields, "children[$index].fields")
            }
            definition.fields.filter { it.type == "Table" }.forEach { field ->
                if (definition.children.none { it.doctype == field.target || it.name == field.target }) {
                    throw MetadataException("未定义的子表目标：${field.target}", "fields.${field.name}.target")
                }
            }
            validateLinks(definition.fields, "fields")
            definition.listFields.forEach { field ->
                if (field != "name" && definition.field(field) == null) {
                    throw MetadataException("视图引用了未知字段：$field", "views.fields")
                }
            }
        }
    }

    private fun validateLinks(
        fields: List<FieldDefinition>,
        location: String,
    ) {
        fields.filter { it.type == "Link" }.forEach { field ->
            if (field.target !in referenceTargets && field.target !in allDocTypes) {
                throw MetadataException("未定义的关联目标：${field.target}", "$location.${field.name}.target")
            }
        }
    }

    private fun validateFields(
        fields: List<FieldDefinition>,
        location: String,
    ) {
        val names = fields.map { it.name }
        if (names.size != names.toSet().size) throw MetadataException("字段名称重复", location)
        fields.forEach { field ->
            if (!field.name.matches(Regex("[a-z][a-z0-9_]*"))) {
                throw MetadataException("字段名称不合法：${field.name}", "$location.${field.name}")
            }
            if (field.type !in supportedTypes) {
                throw MetadataException("不支持的字段类型：${field.type}", "$location.${field.name}.type")
            }
            if (field.type == "Link" && field.target.isNullOrBlank()) {
                throw MetadataException("Link 字段必须指定 target", "$location.${field.name}.target")
            }
            if (field.type == "Select" && field.options.isEmpty()) {
                throw MetadataException("Select 字段必须提供 options", "$location.${field.name}.options")
            }
        }
    }
}
