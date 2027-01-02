package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import java.math.BigDecimal
import java.math.RoundingMode

data class LinkFilterDefinition(
    val targetField: String,
    val value: Any? = null,
    val sourceField: String? = null,
)

data class FetchFromDefinition(
    val linkField: String,
    val sourceField: String,
)

enum class FieldType(val metadataValue: String) {
    TEXT("Text"),
    LINK("Link"),
    DATE("Date"),
    SELECT("Select"),
    MONEY("Money"),
    QUANTITY("Quantity"),
    DECIMAL("Decimal"),
    TABLE("Table");

    companion object {
        fun fromMetadata(value: String, location: String): FieldType =
            entries.firstOrNull { it.metadataValue == value }
                ?: throw MetadataException("不支持的字段类型：$value", location)
    }
}

private val numericFieldTypes = setOf(FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL)

enum class FieldCalculationOperation(val metadataValue: String) {
    MULTIPLY("multiply"),
    SUM("sum");

    companion object {
        fun fromMetadata(value: String, location: String): FieldCalculationOperation =
            entries.firstOrNull { it.metadataValue == value }
                ?: throw MetadataException("不支持的字段计算操作：$value", location)
    }
}

enum class FieldCalculationRoundingMode(val metadataValue: String, val javaRoundingMode: RoundingMode) {
    HALF_UP("HALF_UP", RoundingMode.HALF_UP),
    HALF_EVEN("HALF_EVEN", RoundingMode.HALF_EVEN),
    DOWN("DOWN", RoundingMode.DOWN),
    UP("UP", RoundingMode.UP),
    CEILING("CEILING", RoundingMode.CEILING),
    FLOOR("FLOOR", RoundingMode.FLOOR);

    companion object {
        fun fromMetadata(value: String, location: String): FieldCalculationRoundingMode =
            entries.firstOrNull { it.metadataValue == value }
                ?: throw MetadataException("不支持的舍入规则：$value", location)
    }
}

data class FieldCalculation(
    val operation: FieldCalculationOperation,
    val fields: List<String> = emptyList(),
    val table: String? = null,
    val field: String? = null,
    val precision: Int = 2,
    val roundingMode: FieldCalculationRoundingMode = FieldCalculationRoundingMode.HALF_UP,
)

data class FieldDefinition(
    val name: String,
    val label: String,
    val type: FieldType,
    val required: Boolean = false,
    val target: String? = null,
    val dictionary: String? = null,
    val options: List<String> = emptyList(),
    val readOnly: Boolean = false,
    val unique: Boolean = false,
    val defaultValue: Any? = null,
    val showIdentifier: Boolean = false,
    val filters: List<LinkFilterDefinition> = emptyList(),
    val fetchFrom: FetchFromDefinition? = null,
    val precision: Int? = null,
    val calculation: FieldCalculation? = null,
) {
    val numericPrecision: Int
        get() = precision ?: when (type) {
            FieldType.MONEY -> 2
            FieldType.QUANTITY, FieldType.DECIMAL -> 6
            else -> 6
        }
}

data class ChildDefinition(
    val doctype: String,
    val name: String,
    val targetName: String,
    val label: String,
    val table: String,
    val fields: List<FieldDefinition>,
)

enum class DocumentScope {
    PLATFORM,
    TENANT,
}

data class DocumentDefinition(
    val doctype: String,
    val name: String,
    val version: Int,
    val table: String,
    val fields: List<FieldDefinition>,
    val children: List<ChildDefinition>,
    val listFields: List<String>,
    val displayField: String? = null,
    val quickEntryFields: List<String> = emptyList(),
    val identifierField: String? = null,
    val module: String = "",
    val scope: DocumentScope = DocumentScope.TENANT,
    val filterFields: List<String> = listFields,
    val sortFields: List<String> = listFields,
    val searchFields: List<String> = listFields,
    val quickFilterFields: List<String> = emptyList(),
    val defaultSearchField: String? = null,
    val defaultSortField: String = "modified_at",
    val defaultSortDirection: String = "desc",
    val statusField: String? = null,
    val editableValues: List<String> = emptyList(),
    val permissions: List<PermissionRule> = emptyList(),
) {
    private val fieldsByName by lazy(LazyThreadSafetyMode.PUBLICATION) { fields.associateBy { it.name } }
    private val childrenByTarget by lazy(LazyThreadSafetyMode.PUBLICATION) { children.associateBy { it.targetName } }

    fun field(name: String): FieldDefinition? = fieldsByName[name]

    fun child(targetName: String): ChildDefinition? = childrenByTarget[targetName]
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
    private val scope: DocumentScope,
) {
    private val definitionsByName = definitions.values.associateBy { it.name }

    fun get(name: String): DocumentDefinition =
        definitions[name] ?: definitionsByName[name]
            ?: throw MetadataException("未知 DocType：$name", "doctype")

    fun find(doctype: String): DocumentDefinition? = definitions[doctype]

    fun all(): Collection<DocumentDefinition> = definitions.values

    fun scope(): DocumentScope = scope

    fun externalReferenceTargets(): Set<String> = referenceTargets - allDocTypes

    fun raw(name: String): JsonObject {
        val definition = get(name)
        val metadata = rawDefinitions.getValue(definition.doctype).copy()
        if (definition.identifierField != null) metadata.put("identifierField", definition.identifierField)
        else metadata.remove("identifierField")
        if (definition.children.isNotEmpty()) {
            val childMetadata = JsonArray()
            definition.children.forEach { child ->
                val childJson = rawDefinitions.getValue(child.doctype).copy()
                childMetadata.add(childJson.put("parentField", child.name))
            }
            metadata.put("children", childMetadata)
        }
        return metadata
    }

    fun raw(name: String, context: RequestContext): JsonObject {
        val definition = get(name)
        DocumentPermissionEvaluator.require(context, definition.scope, DocumentOperation.READ, definition)
        val metadata = raw(name)
        metadata.put("canCreate", DocumentPermissionEvaluator.canCreate(context, definition.scope, definition))
        val visibleRootFields = definition.fields.filter { field ->
            DocumentPermissionEvaluator.canReadField(context, definition.scope, definition, field.name)
        }
        val visibleRootNames = visibleRootFields.map { it.name }.toSet()
        val rootFields = JsonArray()
        metadata.getJsonArray("fields", JsonArray()).forEach { rawField ->
            val fieldJson = rawField as? JsonObject ?: return@forEach
            val field = visibleRootFields.firstOrNull { it.name == fieldJson.getString("name") } ?: return@forEach
            fieldJson.put(
                "readOnly",
                field.readOnly || !DocumentPermissionEvaluator.canWriteField(context, definition.scope, definition, field.name),
            )
            fieldJson.put(
                "createReadOnly",
                field.readOnly || !DocumentPermissionEvaluator.canWriteField(
                    context,
                    definition.scope,
                    definition,
                    field.name,
                    DocumentOperation.CREATE,
                ),
            )
            rootFields.add(fieldJson)
        }
        metadata.put("fields", rootFields)

        val childMetadata = metadata.getJsonArray("children")
        if (childMetadata != null) {
            val visibleChildren = JsonArray()
            childMetadata.forEach childLoop@{ rawChild ->
                val childJson = rawChild as? JsonObject ?: return@childLoop
                val parentField = childJson.getString("parentField") ?: return@childLoop
                if (parentField !in visibleRootNames) return@childLoop
                val child = definition.children.firstOrNull { it.name == parentField } ?: return@childLoop
                val childFields = JsonArray()
                childJson.getJsonArray("fields", JsonArray()).forEach childFieldLoop@{ rawField ->
                    val fieldJson = rawField as? JsonObject ?: return@childFieldLoop
                    val fieldName = fieldJson.getString("name") ?: return@childFieldLoop
                    val childField = child.fields.firstOrNull { it.name == fieldName } ?: return@childFieldLoop
                    val fieldPath = "$parentField.$fieldName"
                    if (!DocumentPermissionEvaluator.canReadField(context, definition.scope, definition, fieldPath)) {
                        return@childFieldLoop
                    }
                    fieldJson.put(
                        "readOnly",
                        childField.readOnly ||
                            !DocumentPermissionEvaluator.canWriteField(context, definition.scope, definition, fieldPath),
                    )
                    childFields.add(fieldJson)
                }
                childJson.put("fields", childFields)
                visibleChildren.add(childJson)
            }
            if (visibleChildren.size() == 0) metadata.remove("children") else metadata.put("children", visibleChildren)
        }

        definition.identifierField?.let { field ->
            if (!DocumentPermissionEvaluator.canReadField(context, definition.scope, definition, field)) {
                metadata.remove("identifierField")
            }
        }
        definition.displayField?.let { field ->
            if (!DocumentPermissionEvaluator.canReadField(context, definition.scope, definition, field)) {
                metadata.remove("displayField")
            }
        }

        metadata.getJsonObject("views")?.let { views ->
            views.getJsonObject("list")?.let { list ->
                listOf("fields", "filters", "sort", "quickFilters", "pinnedColumns").forEach { key ->
                    filterFieldArray(list, key, visibleRootNames)
                }
                when (val searchConfig = list.getValue("search")) {
                    is JsonArray -> {
                        val filtered = JsonArray()
                        searchConfig.forEach { value -> if (value is String && value in visibleRootNames) filtered.add(value) }
                        list.put("search", filtered)
                    }
                    is JsonObject -> {
                        filterFieldArray(searchConfig, "fields", visibleRootNames)
                        searchConfig.getString("defaultField")
                            ?.takeIf { it !in visibleRootNames }
                            ?.let { searchConfig.remove("defaultField") }
                    }
                }
                list.getJsonObject("defaultSort")?.let { sort ->
                    sort.getString("field")?.takeIf { it !in visibleRootNames }?.let { sort.remove("field") }
                }
                list.getJsonArray("actions")?.let { actions ->
                    val visibleActions = JsonArray()
                    actions.forEach { rawAction ->
                        val action = rawAction as? JsonObject ?: return@forEach
                        val actionName = action.getString("name") ?: return@forEach
                        if (DocumentPermissionEvaluator.canExecuteAction(context, definition.scope, definition, actionName)) {
                            visibleActions.add(action)
                        }
                    }
                    list.put("actions", visibleActions)
                }
            }
            views.getJsonObject("form")?.let { form ->
                form.getString("statusField")?.takeIf { it !in visibleRootNames }?.let {
                    form.remove("statusField")
                    form.remove("editableValues")
                }
                form.getJsonArray("sections")?.let { sections ->
                val visibleSections = JsonArray()
                sections.forEach sectionLoop@{ rawSection ->
                    val section = rawSection as? JsonObject ?: return@sectionLoop
                    filterFieldArray(section, "fields", visibleRootNames)
                    filterFieldArray(section, "moreFields", visibleRootNames)
                    if (section.getJsonArray("fields", JsonArray()).size() > 0 ||
                        section.getJsonArray("moreFields", JsonArray()).size() > 0
                    ) {
                        visibleSections.add(section)
                    }
                }
                form.put("sections", visibleSections)
                }
            }
        }
        return metadata
    }

    private fun filterFieldArray(container: JsonObject, key: String, visibleFields: Set<String>) {
        val fields = container.getJsonArray(key) ?: return
        val filtered = JsonArray()
        fields.forEach { value -> if (value is String && value in visibleFields) filtered.add(value) }
        container.put(key, filtered)
    }

    companion object {
        private const val MODULE_RESOURCE_ROOT = "apps"

        private fun moduleFromResourcePath(path: String): String? =
            Regex("(?:^|[/!])apps!?/([^/]+)/").find(path)?.groupValues?.get(1)

        private fun parseScope(value: String?, doctype: String): DocumentScope =
            when (value?.lowercase() ?: "tenant") {
                "platform" -> DocumentScope.PLATFORM
                "tenant" -> DocumentScope.TENANT
                else -> throw MetadataException("scope 只能是 platform 或 tenant", "$doctype.scope")
            }

        private fun technicalName(doctype: String): String {
            val normalized = doctype.trim()
                .replace(Regex("([a-z0-9])([A-Z])"), "$1_$2")
                .lowercase()
                .replace(Regex("[^a-z0-9]+"), "_")
                .trim('_')
            if (!normalized.matches(Regex("[a-z][a-z0-9_]*"))) {
                throw MetadataException("doctype 无法推导为合法技术标识", "doctype")
            }
            return normalized
        }

        fun loadAll(classLoader: ClassLoader = Thread.currentThread().contextClassLoader): MetadataRegistry {
            val resources = MetadataResourceLoader.discover(classLoader)
            if (resources.isEmpty()) {
                throw MetadataException("没有发现 DocType 元数据资源", MODULE_RESOURCE_ROOT)
            }
            return fromResources(resources, DocumentScope.TENANT)
        }

        fun loadPlatformAll(classLoader: ClassLoader = Thread.currentThread().contextClassLoader): MetadataRegistry {
            val resources = MetadataResourceLoader.discoverPlatform(classLoader)
            if (resources.isEmpty()) {
                throw MetadataException("没有发现平台 DocType 元数据资源", "$MODULE_RESOURCE_ROOT/platform")
            }
            return fromResources(resources, DocumentScope.PLATFORM)
        }

        fun from(json: JsonObject): MetadataRegistry = fromAll(listOf(json))

        fun fromAll(jsonDocuments: List<JsonObject>): MetadataRegistry {
            val resources = jsonDocuments.mapIndexed { index, json -> "metadata[" + index + "]" to json }
            return fromResources(resources)
        }

        fun fromResources(
            resources: List<Pair<String, JsonObject>>,
            expectedScope: DocumentScope? = null,
        ): MetadataRegistry {
            require(resources.isNotEmpty()) { "至少需要注册一个 DocType" }
            val parsed =
                resources.map { (path, json) ->
                    try {
                        val definition = parse(json)
                        val normalizedPath = path.replace('\\', '/')
                        val platformResource = normalizedPath.startsWith("platform/") ||
                            normalizedPath.contains("/platform/") ||
                            normalizedPath.contains("!/platform/")
                        if (expectedScope != null && definition.scope != expectedScope) {
                            throw MetadataException(
                                "元数据 scope 与加载入口不匹配：期望 $expectedScope，实际 ${definition.scope}",
                                "scope",
                            )
                        }
                        if (expectedScope == DocumentScope.PLATFORM && !platformResource) {
                            throw MetadataException("平台 DocType 必须位于 apps/platform/ 目录", "scope")
                        }
                        if (expectedScope == DocumentScope.TENANT && platformResource) {
                            throw MetadataException("企业 DocType 不得位于 apps/platform/ 目录", "scope")
                        }
                        definition.copy(
                            module = json.getString("module") ?: moduleFromResourcePath(normalizedPath) ?: definition.module,
                        )
                    } catch (failure: MetadataException) {
                        throw MetadataException(failure.message ?: "元数据无效", path + ":" + failure.location)
                    }
                }
            val scopes = parsed.map { it.scope }.toSet()
            require(scopes.size == 1) { "同一 MetadataRegistry 不允许混合 PLATFORM 与 TENANT DocType" }

            val duplicate = parsed.groupBy { it.doctype }.entries.firstOrNull { it.value.size > 1 }
            if (duplicate != null) {
                val paths = resources.filter { it.second.getString("doctype") == duplicate.key }.joinToString { it.first }
                throw MetadataException("DocType 重复注册：" + duplicate.key + "，资源：" + paths, "doctype")
            }

            val duplicateName = parsed.groupBy { it.name }.entries.firstOrNull { it.value.size > 1 }
            if (duplicateName != null) {
                val paths = parsed.indices.filter { parsed[it].name == duplicateName.key }
                    .joinToString { resources[it].first }
                throw MetadataException("doctype 推导出的技术标识重复：" + duplicateName.key + "，资源：" + paths, "doctype")
            }
            // 子 DocType 身份只由父级 Table.target 推断，不重复维护 isChild 标记。
            val childNames = parsed.flatMap { definition ->
                definition.fields.filter { it.type == FieldType.TABLE }.mapNotNull { it.target }
            }.toSet()
            val childDefinitions = parsed.filter { it.name in childNames }
            val rootDefinitions = parsed.filterNot { it.name in childNames }
            val childrenByName = childDefinitions.associateBy { it.name }

            val parentReferences =
                rootDefinitions.flatMap { parent ->
                    parent.fields.filter { it.type == FieldType.TABLE }.map { field ->
                        val target = field.target
                            ?: throw MetadataException("Table 字段必须指定 target", "fields.${field.name}.target")
                        Triple(parent, field, target)
                    }
                }
            parentReferences.forEach { (_, field, target) ->
                childrenByName[target] ?: throw MetadataException(
                        "Table.target 必须引用已声明的子 DocType name：$target",
                        "fields.${field.name}.target",
                    )
            }
            val parentReferencesByTarget = parentReferences.groupBy { it.third }
            childDefinitions.forEach { child ->
                val referenceCount = parentReferencesByTarget[child.name].orEmpty().size
                if (referenceCount != 1) {
                    throw MetadataException(
                        "子表必须且只能被一个父 DocType 的 Table 字段引用，实际引用数：$referenceCount",
                        "metadata[${parsed.indexOf(child)}].name",
                    )
                }
            }

            val resolvedRoots =
                rootDefinitions.map { parent ->
                    val childTables =
                        parent.fields.filter { it.type == FieldType.TABLE }.map { field ->
                            val child = childrenByName.getValue(field.target!!)
                            ChildDefinition(
                                doctype = child.doctype,
                                name = field.name,
                                targetName = child.name,
                                label = field.label,
                                table = child.table,
                                fields = child.fields,
                            )
                        }
                    parent.copy(children = childTables)
                }
            val targets =
                resources
                    .flatMap { (_, json) ->
                        json.getJsonArray("referenceTargets")?.map { it.toString() } ?: emptyList()
                    }.toSet()
            val raw = resources.associate { (_, json) ->
                json.copy().also { it.remove("name") }.let { json.getString("doctype")!! to it }
            }
            return MetadataRegistry(
                resolvedRoots.associateBy { it.doctype },
                raw,
                targets,
                parsed.map { it.doctype }.toSet(),
                scopes.single(),
            ).also { it.validate() }
        }

        fun parse(json: JsonObject): DocumentDefinition {
            val doctype = json.getString("doctype") ?: throw MetadataException("缺少 DocType", "doctype")
            val fields = parseFields(json.getJsonArray("fields"), "$doctype.fields")
            val quickEntryFields = when (val value = json.getValue("quickEntry")) {
                null -> emptyList()
                is JsonObject -> {
                    if (value.fieldNames() != setOf("fields")) {
                        throw MetadataException("quickEntry 只允许 fields 配置", "$doctype.quickEntry")
                    }
                    val configured = value.getJsonArray("fields")
                        ?: throw MetadataException("quickEntry.fields 必须是数组", "$doctype.quickEntry.fields")
                    configured.mapIndexed { index, item ->
                        item as? String
                            ?: throw MetadataException("快速创建字段必须是字符串字段名", "$doctype.quickEntry.fields[$index]")
                    }
                }
                else -> throw MetadataException("quickEntry 必须是对象", "$doctype.quickEntry")
            }
            val children = emptyList<ChildDefinition>()
            val views = json.getJsonObject("views")
            val list = views?.getJsonObject("list")
            val form = views?.getJsonObject("form")
            val statusField = form?.getValue("statusField")?.let { value ->
                value as? String ?: throw MetadataException("状态字段必须是字符串字段名", "views.form.statusField")
            }
            val editableValues = when (val value = form?.getValue("editableValues")) {
                is JsonArray -> value.mapIndexed { index, item ->
                    item as? String ?: throw MetadataException("可编辑状态必须是字符串", "views.form.editableValues[$index]")
                }
                null -> emptyList()
                else -> throw MetadataException("可编辑状态必须是数组", "views.form.editableValues")
            }
            val statusAwareFields = fields.map { field ->
                if (field.name == statusField) field.copy(readOnly = true) else field
            }
            val listFields =
                list?.getJsonArray("fields")?.mapIndexed { index, value ->
                    value as? String
                        ?: throw MetadataException("列表字段必须是字符串字段名", "views.list.fields[$index]")
                } ?: emptyList()
            fun configuredFields(key: String): List<String> =
                list?.getJsonArray(key)?.mapIndexed { index, value ->
                    value as? String
                        ?: throw MetadataException("$key 配置必须是字符串字段名", "views.list.$key[$index]")
                } ?: emptyList()
            val quickFilterFields = list?.getJsonArray("quickFilters")?.mapIndexed { index, value ->
                value as? String
                    ?: throw MetadataException("快速搜索项必须是字符串字段名", "views.list.quickFilters[$index]")
            } ?: emptyList()
            val searchConfig = list?.getValue("search")
            val configuredSearchFields = when (searchConfig) {
                is JsonArray -> searchConfig.mapIndexed { index, value ->
                    value as? String ?: throw MetadataException("搜索字段必须是字符串", "views.list.search[$index]")
                }
                is JsonObject -> searchConfig.getJsonArray("fields")?.mapIndexed { index, value ->
                    value as? String ?: throw MetadataException("搜索字段必须是字符串", "views.list.search.fields[$index]")
                } ?: emptyList()
                null -> emptyList()
                else -> throw MetadataException("搜索配置必须是数组或对象", "views.list.search")
            }
            val defaultSort = list?.getJsonObject("defaultSort")
            val fallbackListFields = fields.filter { it.type != FieldType.TABLE }.map { it.name }
            val resolvedListFields = (listFields.ifEmpty { fallbackListFields }).distinct()
            return DocumentDefinition(
                doctype = doctype,
                name = technicalName(doctype),
                version = json.getInteger("version") ?: 1,
                table = json.getString("table") ?: throw MetadataException("缺少主表映射", "table"),
                fields = statusAwareFields,
                children = children,
                displayField = json.getString("displayField"),
                quickEntryFields = quickEntryFields,
                identifierField = json.getString("identifierField") ?: fields
                    .filter { it.type == FieldType.TEXT && it.unique && (it.name.endsWith("_no") || it.name.endsWith("_code")) }
                    .singleOrNull()?.name,
                module = json.getString("module") ?: "",
                scope = parseScope(json.getString("scope"), doctype),
                listFields = resolvedListFields,
                filterFields = configuredFields("filters").ifEmpty { resolvedListFields },
                sortFields = configuredFields("sort").ifEmpty { (resolvedListFields + (defaultSort?.getString("field") ?: "modified_at")).distinct() },
                searchFields = configuredSearchFields.ifEmpty { resolvedListFields },
                quickFilterFields = quickFilterFields,
                defaultSearchField = (searchConfig as? JsonObject)?.getString("defaultField"),
                defaultSortField = defaultSort?.getString("field") ?: "modified_at",
                defaultSortDirection = defaultSort?.getString("direction")?.lowercase() ?: "desc",
                statusField = statusField,
                editableValues = editableValues,
                permissions = parsePermissions(
                    json.getValue("permissions"),
                    parseScope(json.getString("scope"), doctype),
                    doctype,
                ),
            )
        }

        private fun parsePermissions(
            value: Any?,
            scope: DocumentScope,
            doctype: String,
        ): List<PermissionRule> {
            if (value == null) return emptyList()
            val permissions = value as? JsonObject
                ?: throw MetadataException("permissions 必须是对象", "$doctype.permissions")
            if (permissions.fieldNames() != setOf("rules")) {
                throw MetadataException("permissions 只允许 rules 配置", "$doctype.permissions")
            }
            val rules = permissions.getJsonArray("rules")
                ?: throw MetadataException("permissions.rules 必须是数组", "$doctype.permissions.rules")
            return rules.mapIndexed { index, value ->
                val location = "$doctype.permissions.rules[$index]"
                val rule = value as? JsonObject
                    ?: throw MetadataException("权限规则必须是对象", location)
                val allowedKeys = setOf("role", "resource", "operation", "effect", "name")
                if (rule.fieldNames().any { it !in allowedKeys } ||
                    !rule.fieldNames().containsAll(setOf("role", "resource", "operation", "effect"))
                ) {
                    throw MetadataException("权限规则字段无效", location)
                }
                val role = when (rule.getString("role")) {
                    "TENANT_ADMIN" -> RequestPrincipalRole.TENANT_ADMIN
                    "TENANT_USER" -> RequestPrincipalRole.TENANT_USER
                    "PLATFORM_ADMIN" -> RequestPrincipalRole.PLATFORM_ADMIN
                    else -> throw MetadataException("权限规则角色无效", "$location.role")
                }
                if ((scope == DocumentScope.TENANT && role == RequestPrincipalRole.PLATFORM_ADMIN) ||
                    (scope == DocumentScope.PLATFORM && role != RequestPrincipalRole.PLATFORM_ADMIN)
                ) {
                    throw MetadataException("权限规则角色与 DocType 作用域不匹配", "$location.role")
                }
                val resource = runCatching {
                    PermissionResource.valueOf(rule.getString("resource")?.uppercase() ?: "")
                }.getOrElse {
                    throw MetadataException("权限资源只能是 DOCUMENT、FIELD 或 ACTION", "$location.resource")
                }
                val operation = runCatching {
                    DocumentOperation.valueOf(rule.getString("operation")?.uppercase() ?: "")
                }.getOrElse {
                    throw MetadataException("权限操作无效", "$location.operation")
                }
                val effect = runCatching {
                    PermissionEffect.valueOf(rule.getString("effect")?.uppercase() ?: "")
                }.getOrElse {
                    throw MetadataException("权限效果只能是 ALLOW 或 DENY", "$location.effect")
                }
                val name = when (val configured = rule.getValue("name")) {
                    null -> null
                    is String -> configured.trim().takeIf { it.isNotEmpty() }
                        ?: throw MetadataException("权限规则 name 不能为空", "$location.name")
                    else -> throw MetadataException("权限规则 name 必须是字符串", "$location.name")
                }
                val validOperation = when (resource) {
                    PermissionResource.DOCUMENT -> {
                        if (name != null) throw MetadataException("DOCUMENT 权限规则不允许 name", "$location.name")
                        operation in setOf(
                            DocumentOperation.READ,
                            DocumentOperation.LIST,
                            DocumentOperation.CREATE,
                            DocumentOperation.UPDATE,
                            DocumentOperation.DELETE,
                            DocumentOperation.MANAGE_NUMBER_RULES,
                        )
                    }
                    PermissionResource.FIELD -> {
                        if (name == null) throw MetadataException("FIELD 权限规则必须声明 name", "$location.name")
                        operation in setOf(DocumentOperation.READ_FIELD, DocumentOperation.WRITE_FIELD)
                    }
                    PermissionResource.ACTION -> {
                        if (name == null) throw MetadataException("ACTION 权限规则必须声明 name", "$location.name")
                        operation == DocumentOperation.EXECUTE_ACTION
                    }
                }
                if (!validOperation) {
                    throw MetadataException("权限资源与操作不匹配", location)
                }
                if (name != null && name != "*" &&
                    !name.matches(Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)*"))
                ) {
                    throw MetadataException("权限规则 name 格式无效", "$location.name")
                }
                PermissionRule(role, resource, operation, effect, name)
            }.also { parsed ->
                val duplicate = parsed.groupBy { it }.entries.firstOrNull { it.value.size > 1 }
                if (duplicate != null) {
                    throw MetadataException("权限规则重复声明", "$doctype.permissions.rules")
                }
            }
        }

        private fun parseNumericPrecision(value: Any?, type: FieldType, location: String): Int? {
            if (value == null) return null
            if (type !in numericFieldTypes) throw MetadataException("precision 只能用于 Money、Quantity 或 Decimal 字段", location)
            val number = value as? Number
                ?: throw MetadataException("precision 必须是 0 到 6 之间的整数", location)
            val precision = try {
                BigDecimal(number.toString()).intValueExact()
            } catch (_: Exception) {
                throw MetadataException("precision 必须是 0 到 6 之间的整数", location)
            }
            if (precision !in 0..6) throw MetadataException("precision 必须是 0 到 6 之间的整数", location)
            return precision
        }

        private fun parseCalculationPrecision(value: Any?, location: String): Int {
            if (value == null) return 2
            val number = value as? Number
                ?: throw MetadataException("calculation.precision 必须是 0 到 6 之间的整数", location)
            val precision = try {
                BigDecimal(number.toString()).intValueExact()
            } catch (_: Exception) {
                throw MetadataException("calculation.precision 必须是 0 到 6 之间的整数", location)
            }
            if (precision !in 0..6) throw MetadataException("calculation.precision 必须是 0 到 6 之间的整数", location)
            return precision
        }

        private fun parseFieldCalculation(value: Any?, location: String): FieldCalculation? {
            if (value == null) return null
            val calculation = value as? JsonObject ?: throw MetadataException("calculation 必须是对象", location)
            val operationValue = calculation.getValue("operation") as? String
                ?: throw MetadataException("calculation.operation 必须是字符串", "$location.operation")
            val operation = FieldCalculationOperation.fromMetadata(operationValue, "$location.operation")
            val allowedKeys = when (operation) {
                FieldCalculationOperation.MULTIPLY -> setOf("operation", "fields", "precision", "roundingMode")
                FieldCalculationOperation.SUM -> setOf("operation", "table", "field", "precision", "roundingMode")
            }
            val unknown = calculation.fieldNames().firstOrNull { it !in allowedKeys }
            if (unknown != null) throw MetadataException("calculation 包含未知配置：$unknown", "$location.$unknown")
            val precision = parseCalculationPrecision(calculation.getValue("precision"), "$location.precision")
            val roundingValue = when (val configured = calculation.getValue("roundingMode")) {
                null -> FieldCalculationRoundingMode.HALF_UP.metadataValue
                is String -> configured
                else -> throw MetadataException("calculation.roundingMode 必须是字符串", "$location.roundingMode")
            }
            val roundingMode = FieldCalculationRoundingMode.fromMetadata(roundingValue, "$location.roundingMode")
            return when (operation) {
                FieldCalculationOperation.MULTIPLY -> {
                    val rawFields = calculation.getJsonArray("fields")
                        ?: throw MetadataException("multiply calculation 必须声明 fields 数组", "$location.fields")
                    val fields = rawFields.mapIndexed { index, raw ->
                        raw as? String ?: throw MetadataException("multiply calculation 的字段名必须是字符串", "$location.fields[$index]")
                    }
                    if (fields.size < 2 || fields.any { it.isBlank() } || fields.size != fields.toSet().size) {
                        throw MetadataException("multiply calculation 至少需要两个不重复的字段名", "$location.fields")
                    }
                    FieldCalculation(operation, fields = fields, precision = precision, roundingMode = roundingMode)
                }
                FieldCalculationOperation.SUM -> {
                    val table = calculation.getValue("table") as? String
                        ?: throw MetadataException("sum calculation 必须声明 table", "$location.table")
                    val field = calculation.getValue("field") as? String
                        ?: throw MetadataException("sum calculation 必须声明 field", "$location.field")
                    if (table.isBlank() || field.isBlank()) throw MetadataException("sum calculation 的 table 和 field 不能为空", location)
                    FieldCalculation(operation, table = table, field = field, precision = precision, roundingMode = roundingMode)
                }
            }
        }

        private fun parseFields(
            array: JsonArray?,
            location: String,
        ): List<FieldDefinition> =
            array?.mapIndexed { index, value ->
                val field =
                    value as? JsonObject
                        ?: throw MetadataException("字段定义必须是对象", "$location[$index]")
                if (field.fieldNames().contains("dbColumn")) {
                    throw MetadataException("字段名必须与数据库列名一致，不支持 dbColumn", "$location[$index].dbColumn")
                }
                val name = field.getString("name") ?: throw MetadataException("缺少字段名称", "$location[$index].name")
                val type = FieldType.fromMetadata(
                    field.getString("type") ?: throw MetadataException("缺少字段类型", "$location[$index].type"),
                    "$location.$name.type",
                )
                val precision = parseNumericPrecision(field.getValue("precision"), type, "$location[$index].precision")
                val calculation = parseFieldCalculation(field.getValue("calculation"), "$location[$index].calculation")
                val fetchFrom = when (val configured = field.getValue("fetchFrom")) {
                    is JsonObject -> {
                        val linkField = configured.getString("linkField")
                            ?: throw MetadataException("Fetch From 必须声明 linkField", location + "[" + index + "].fetchFrom.linkField")
                        val sourceField = configured.getString("sourceField")
                            ?: throw MetadataException("Fetch From 必须声明 sourceField", location + "[" + index + "].fetchFrom.sourceField")
                        if (configured.fieldNames() != setOf("linkField", "sourceField")) {
                            throw MetadataException("Fetch From 只允许 linkField 和 sourceField 配置", location + "[" + index + "].fetchFrom")
                        }
                        FetchFromDefinition(linkField, sourceField)
                    }
                    null -> null
                    else -> throw MetadataException("Fetch From 必须是对象", location + "[" + index + "].fetchFrom")
                }
                FieldDefinition(
                    name = name,
                    label = field.getString("label") ?: name,
                    type = type,
                    required = field.getBoolean("required") ?: false,
                    target = field.getString("target"),
                    dictionary = field.getString("dictionary"),
                    options = field.getJsonArray("options")?.map { it.toString() } ?: emptyList(),
                    readOnly = field.getBoolean("readOnly") ?: false,
                    unique = field.getBoolean("unique") ?: false,
                    defaultValue = field.getValue("defaultValue"),
                    showIdentifier = field.getBoolean("showIdentifier") ?: false,
                    filters = field.getJsonObject("filters")?.fieldNames()?.map { targetField ->
                        val value = field.getJsonObject("filters").getValue(targetField)
                        if (value is JsonObject) {
                            val sourceField = value.getString("field")
                                ?: throw MetadataException("动态关联筛选必须声明 source field", "$location[$index].filters.$targetField.field")
                            if (value.fieldNames() != setOf("field")) {
                                throw MetadataException("动态关联筛选只允许 field 配置", "$location[$index].filters.$targetField")
                            }
                            LinkFilterDefinition(targetField = targetField, sourceField = sourceField)
                        } else {
                            if (value == null || value is JsonArray || value is Map<*, *>) {
                                throw MetadataException("静态关联筛选值必须是非空标量", "$location[$index].filters.$targetField")
                            }
                            LinkFilterDefinition(targetField = targetField, value = value)
                        }
                    } ?: emptyList(),
                    fetchFrom = fetchFrom,
                    precision = precision,
                    calculation = calculation,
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
            definition.permissions
                .filter { it.resource == PermissionResource.FIELD && it.name != "*" }
                .forEach { rule ->
                    val parts = rule.name!!.split(".")
                    val exists = when (parts.size) {
                        1 -> definition.field(parts[0]) != null
                        2 -> definition.children
                            .firstOrNull { it.name == parts[0] }
                            ?.fields
                            ?.any { it.name == parts[1] } == true
                        else -> false
                    }
                    if (!exists) {
                        throw MetadataException(
                            "权限规则引用未知字段：${rule.name}",
                            "permissions.rules",
                        )
                    }
                }
            definition.displayField?.let { displayField ->
                val field =
                    definition.field(displayField)
                        ?: throw MetadataException("展示字段未定义", "displayField")
                if (field.type != FieldType.TEXT) {
                    throw MetadataException("展示字段必须是 Text 类型", "displayField")
                }
            }
            definition.identifierField?.let { identifierField ->
                val field = definition.field(identifierField)
                    ?: throw MetadataException("业务标识字段未定义", "identifierField")
                if (field.type != FieldType.TEXT || !field.unique) {
                    throw MetadataException("业务标识字段必须是唯一文本字段", "identifierField")
                }
            }
            if (definition.statusField == null && definition.editableValues.isNotEmpty()) {
                throw MetadataException("editableValues 必须与 statusField 一起配置", "views.form.editableValues")
            }
            definition.statusField?.let { statusField ->
                val field = definition.field(statusField)
                    ?: throw MetadataException("状态字段未定义", "views.form.statusField")
                if (field.type != FieldType.SELECT) {
                    throw MetadataException("状态字段必须是 Select 类型", "views.form.statusField")
                }
                if (definition.editableValues.any { it.isBlank() } ||
                    definition.editableValues.size != definition.editableValues.toSet().size
                ) {
                    throw MetadataException("可编辑状态不能包含空值或重复值", "views.form.editableValues")
                }
                if (field.dictionary.isNullOrBlank() && !field.options.containsAll(definition.editableValues)) {
                    throw MetadataException("可编辑状态必须包含在状态字段选项中", "views.form.editableValues")
                }
            }
            validateFields(definition.fields, "fields")
            if (definition.quickEntryFields.size != definition.quickEntryFields.toSet().size) {
                throw MetadataException("快速创建字段不能重复声明", "quickEntry.fields")
            }
            definition.quickEntryFields.forEach { name ->
                val field = definition.field(name)
                    ?: throw MetadataException("快速创建配置引用了未知字段：$name", "quickEntry.fields")
                if (field.type !in setOf(
                        FieldType.TEXT,
                        FieldType.SELECT,
                        FieldType.DATE,
                        FieldType.MONEY,
                        FieldType.QUANTITY,
                        FieldType.DECIMAL,
                    )
                ) {
                    throw MetadataException("不支持该字段类型的快速创建控件：${field.type.metadataValue}", "quickEntry.fields")
                }
                if (field.readOnly) {
                    throw MetadataException("只读字段不能用于快速创建：$name", "quickEntry.fields")
                }
            }
            val physicalColumns = definition.fields.filter { it.type != FieldType.TABLE }.map { field ->
                if (field.type == FieldType.LINK && !field.name.endsWith("_id")) "${field.name}_id" else field.name
            }
            val duplicatePhysicalColumn = physicalColumns.groupingBy { it }.eachCount().entries.firstOrNull { it.value > 1 }
            if (duplicatePhysicalColumn != null) {
                throw MetadataException("多个字段对应同一数据库列：${duplicatePhysicalColumn.key}", "fields")
            }
            val childNames = definition.children.map { it.name }.toSet()
            if (childNames.size != definition.children.size) {
                throw MetadataException("子表名称重复", "children")
            }
            definition.children.forEachIndexed { index, child ->
                if (!child.name.matches(Regex("[a-z][a-z0-9_]*"))) {
                    throw MetadataException("子表元数据名称不合法", "children[$index].name")
                }
                if (!child.table.matches(Regex("[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*"))) {
                    throw MetadataException("表名必须使用 schema.table 格式", "children[$index].table")
                }
                if (child.fields.any { it.type == FieldType.TABLE }) {
                    throw MetadataException("子表 DocType 不支持嵌套 Table 字段", "children[$index].fields")
                }
                if (child.fields.any { it.name == "line_no" || it.name == "code" }) {
                    throw MetadataException("子表 line_no 由 Runtime 管理排序，不应重复声明为业务字段", "children[$index].fields")
                }
                validateFields(child.fields, "children[$index].fields")
                validateLinks(child.fields, "children[$index].fields")
                validateFetchFrom(child.fields, "children[" + index + "].fields")
            }
            definition.fields.filter { it.type == FieldType.TABLE }.forEach { field ->
                if (definition.children.none { it.targetName == field.target }) {
                    throw MetadataException("未定义的子表目标：${field.target}", "fields.${field.name}.target")
                }
            }
            validateLinks(definition.fields, "fields")
            validateFetchFrom(definition.fields, "fields")
            validateFieldCalculations(definition)
            definition.listFields.forEach { field ->
                val listField = definition.field(field)
                    ?: throw MetadataException("DocType ${definition.doctype} 的视图引用了未知字段：$field", "views.list.fields")
                if (listField.type == FieldType.TABLE) {
                    throw MetadataException("Table 字段不能作为列表列：$field", "views.list.fields")
                }
            }
            if (definition.quickFilterFields.size != definition.quickFilterFields.toSet().size) {
                throw MetadataException("快速搜索字段不能重复声明", "views.list.quickFilters")
            }
            definition.quickFilterFields.forEach { field ->
                val quickField = definition.field(field)
                    ?: throw MetadataException("快速搜索配置引用了未知字段：$field", "views.list.quickFilters")
                if (quickField.type == FieldType.TABLE) {
                    throw MetadataException("Table 字段不能用于快速搜索：$field", "views.list.quickFilters")
                }
                if (quickField.type !in setOf(
                        FieldType.TEXT,
                        FieldType.LINK,
                        FieldType.SELECT,
                        FieldType.DATE,
                        FieldType.MONEY,
                        FieldType.QUANTITY,
                        FieldType.DECIMAL,
                    )
                ) {
                    throw MetadataException(
                        "不支持该字段类型的快速搜索控件：${quickField.type.metadataValue}",
                        "views.list.quickFilters",
                    )
                }
            }
            definition.filterFields.distinct().forEach { field ->
                if (definition.field(field) == null) {
                    throw MetadataException("筛选配置引用了未知字段：$field", "views.list.filters")
                }
                if (definition.field(field)?.type == FieldType.TABLE) {
                    throw MetadataException("Table 字段不能用于筛选：$field", "views.list.filters")
                }
            }
            definition.sortFields.distinct().forEach { field ->
                if (field !in setOf("modified_at", "created_at") && definition.field(field) == null) {
                    throw MetadataException("排序配置引用了未知字段：$field", "views.list.sort")
                }
                if (definition.field(field)?.type == FieldType.TABLE) {
                    throw MetadataException("Table 字段不能用于排序：$field", "views.list.sort")
                }
            }
            definition.defaultSearchField?.let { field ->
                if (field !in definition.searchFields) {
                    throw MetadataException("默认搜索字段必须在搜索白名单中声明", "views.list.search.defaultField")
                }
            }
            definition.searchFields.distinct().forEach { field ->
                if (definition.field(field) == null) {
                    throw MetadataException("搜索配置引用了未知字段：$field", "views.list.search")
                }
                if (definition.field(field)?.type == FieldType.TABLE) {
                    throw MetadataException("Table 字段不能用于搜索：$field", "views.list.search")
                }
            }
            if (definition.defaultSortField !in definition.sortFields) {
                throw MetadataException("默认排序字段未在排序白名单中声明", "views.list.defaultSort.field")
            }
            if (definition.defaultSortDirection !in setOf("asc", "desc")) {
                throw MetadataException("默认排序方向只能是 asc 或 desc", "views.list.defaultSort.direction")
            }
        }
    }

    private fun validateLinks(
        fields: List<FieldDefinition>,
        location: String,
    ) {
        fields.filter { it.type == FieldType.LINK }.forEach { field ->
            if (field.target !in referenceTargets && field.target !in allDocTypes) {
                throw MetadataException("未定义的关联目标：${field.target}", "$location.${field.name}.target")
            }
            if (field.filters.isNotEmpty()) {
                val target = definitions[field.target]
                    ?: throw MetadataException("关联筛选暂只支持内部 DocType 目标", "$location.${field.name}.filters")
                if (field.filters.map { it.targetField }.distinct().size != field.filters.size) {
                    throw MetadataException("关联筛选目标字段不能重复", "$location.${field.name}.filters")
                }
                field.filters.forEach { filter ->
                    val targetField = target.field(filter.targetField)
                        ?: throw MetadataException("关联筛选引用了目标 DocType 未知字段：${filter.targetField}", "$location.${field.name}.filters.${filter.targetField}")
                    if (targetField.type == FieldType.TABLE) {
                        throw MetadataException("Table 字段不能用于关联筛选", "$location.${field.name}.filters.${filter.targetField}")
                    }
                    if (filter.sourceField != null) {
                        val sourceField = fields.firstOrNull { it.name == filter.sourceField }
                            ?: throw MetadataException("动态关联筛选引用了当前 DocType 未知字段：${filter.sourceField}", "$location.${field.name}.filters.${filter.targetField}.field")
                        if (sourceField.type == FieldType.TABLE || sourceField.type != targetField.type ||
                            (sourceField.type == FieldType.LINK && sourceField.target != targetField.target)
                        ) {
                            throw MetadataException("动态关联筛选的源字段与目标字段类型必须兼容", "$location.${field.name}.filters.${filter.targetField}.field")
                        }
                    } else {
                        val validValue = when (targetField.type) {
                            FieldType.TEXT, FieldType.SELECT, FieldType.DATE, FieldType.LINK -> filter.value is String
                            FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL -> filter.value is Number || filter.value is String
                            FieldType.TABLE -> false
                        }
                        if (!validValue) {
                            throw MetadataException("静态关联筛选值与目标字段类型不匹配", "$location.${field.name}.filters.${filter.targetField}")
                        }
                    }
                }
            }
        }
    }

    private fun validateFetchFrom(
        fields: List<FieldDefinition>,
        location: String,
    ) {
        fields.filter { it.fetchFrom != null }.forEach { field ->
            val mapping = field.fetchFrom!!
            val linkField = fields.firstOrNull { it.name == mapping.linkField }
                ?: throw MetadataException(
                    "Fetch From 引用了当前字段组中不存在的 Link 字段：" + mapping.linkField,
                    location + "." + field.name + ".fetchFrom.linkField",
                )
            if (linkField.type != FieldType.LINK || linkField.name == field.name) {
                throw MetadataException(
                    "Fetch From 的 linkField 必须是同一字段组中的其他 Link 字段",
                    location + "." + field.name + ".fetchFrom.linkField",
                )
            }
            val target = definitions[linkField.target]
                ?: throw MetadataException(
                    "Fetch From 暂只支持内部 DocType 关联目标",
                    location + "." + field.name + ".fetchFrom.linkField",
                )
            val sourceField = target.field(mapping.sourceField)
                ?: throw MetadataException(
                    "Fetch From 引用了目标 DocType 未知字段：" + mapping.sourceField,
                    location + "." + field.name + ".fetchFrom.sourceField",
                )
            if (sourceField.type == FieldType.TABLE || field.type == FieldType.TABLE ||
                field.type != sourceField.type ||
                (field.type == FieldType.LINK && field.target != sourceField.target)
            ) {
                throw MetadataException(
                    "Fetch From 来源字段与当前字段类型必须兼容",
                    location + "." + field.name + ".fetchFrom.sourceField",
                )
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
            if (field.name == "name") {
                throw MetadataException("业务字段不得使用通用 name，请定义具体业务字段", "$location.${field.name}")
            }
            if (field.name == "code" || field.name == "line_no") {
                throw MetadataException("code / line_no 为系统保留字段，请使用明确的业务字段名称", "$location.${field.name}")
            }
            if (field.precision != null && field.type !in numericFieldTypes) {
                throw MetadataException("precision 只能用于 Money、Quantity 或 Decimal 字段", "$location.${field.name}.precision")
            }
            if (field.unique && field.type == FieldType.TABLE) {
                throw MetadataException("Table 字段不能设置 unique", "$location.${field.name}.unique")
            }
                        if (field.type == FieldType.LINK && field.target.isNullOrBlank()) {
                throw MetadataException("Link 字段必须指定 target", "$location.${field.name}.target")
            }
            if (field.showIdentifier && field.type != FieldType.LINK) {
                throw MetadataException("showIdentifier 只能用于 Link 字段", "$location.${field.name}.showIdentifier")
            }
            if (field.filters.isNotEmpty() && field.type != FieldType.LINK) {
                throw MetadataException("filters 只能用于 Link 字段", "$location.${field.name}.filters")
            }
            if (field.type == FieldType.SELECT && field.options.isEmpty() && field.dictionary.isNullOrBlank()) {
                throw MetadataException("Select 字段必须提供 options", "$location.${field.name}.options")
            }
            field.dictionary?.let { dictionary ->
                if (field.type != FieldType.SELECT) {
                    throw MetadataException("dictionary 只能用于 Select 字段", "$location.${field.name}.dictionary")
                }
                if (!dictionary.matches(Regex("[a-z][a-z0-9_]*"))) {
                    throw MetadataException("字典标识不合法：$dictionary", "$location.${field.name}.dictionary")
                }
            }
        }
    }
    private fun validateFieldCalculations(definition: DocumentDefinition) {
        val numericTypes = setOf(FieldType.MONEY, FieldType.QUANTITY, FieldType.DECIMAL)
        fun validate(fields: List<FieldDefinition>, location: String, allowSum: Boolean) {
            fields.forEach { field ->
                val calculation = field.calculation ?: return@forEach
                val path = "$location.${field.name}.calculation"
                if (field.type !in numericTypes) throw MetadataException("计算结果字段必须是 Money、Quantity 或 Decimal", path)
                if (!field.readOnly) throw MetadataException("计算结果字段必须声明 readOnly=true", path)
                if (field.numericPrecision != calculation.precision) {
                    throw MetadataException("字段 precision 必须与 calculation.precision 一致", "$location.${field.name}.precision")
                }
                when (calculation.operation) {
                    FieldCalculationOperation.MULTIPLY -> calculation.fields.forEach { sourceName ->
                        if (sourceName == field.name) throw MetadataException("multiply calculation 不能引用自身", "$path.fields")
                        val source = fields.firstOrNull { it.name == sourceName }
                            ?: throw MetadataException("multiply calculation 引用了未知字段：$sourceName", "$path.fields")
                        if (source.type !in numericTypes) throw MetadataException("multiply calculation 的来源字段必须是数值类型", "$path.fields")
                        if (source.calculation != null) throw MetadataException("multiply calculation 不能依赖另一个计算字段", "$path.fields")
                    }
                    FieldCalculationOperation.SUM -> {
                        if (!allowSum) throw MetadataException("sum calculation 只能用于父 DocType 字段", path)
                        val tableName = calculation.table!!
                        val tableField = definition.field(tableName)
                            ?: throw MetadataException("sum calculation 引用了未知 Table 字段：$tableName", "$path.table")
                        if (tableField.type != FieldType.TABLE) throw MetadataException("sum calculation.table 必须引用 Table 字段", "$path.table")
                        val child = definition.child(tableField.target!!)
                            ?: throw MetadataException("sum calculation 的子表定义不存在", "$path.table")
                        val sourceName = calculation.field!!
                        val source = child.fields.firstOrNull { it.name == sourceName }
                            ?: throw MetadataException("sum calculation 引用了未知子表字段：$sourceName", "$path.field")
                        if (source.type !in numericTypes || source.type != field.type) {
                            throw MetadataException("sum calculation 的来源字段必须与结果字段数值类型一致", "$path.field")
                        }
                    }
                }
            }
        }
        validate(definition.fields, "fields", allowSum = true)
        definition.children.forEachIndexed { index, child ->
            validate(child.fields, "children[$index].fields", allowSum = false)
        }
    }


}
