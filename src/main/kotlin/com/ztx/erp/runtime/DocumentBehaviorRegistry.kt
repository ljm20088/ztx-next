package com.ztx.erp.runtime

import io.vertx.core.Future
import java.lang.reflect.Modifier
import java.lang.reflect.ParameterizedType
import io.vertx.core.json.JsonObject
import java.net.JarURLConnection
import java.nio.file.Files
import java.nio.file.Paths
import java.util.jar.JarFile

class DocumentBehaviorRegistry private constructor(
    private val behaviors: Map<String, BehaviorChain>,
    internal val routes: List<RegisteredBusinessRoute>,
) {
    private data class BehaviorChain(
        val primary: DocumentBehavior?,
        val extensions: List<DocumentBehaviorExtension>,
    )

    internal fun hasBehavior(doctype: String): Boolean = doctype in behaviors

    fun invokeAction(doctype: String, action: String, context: ApiContext): Future<JsonObject> {
        val chain = behaviors[doctype]
            ?: return Future.failedFuture("DocType 不存在或未注册业务行为：$doctype")
        return try {
            chain.primary?.invokeAction(action, context)
                ?: chain.extensions.firstNotNullOfOrNull { it.invokeAction(action, context) }
                ?: Future.failedFuture("不支持的 DocType 操作：$doctype.$action")
        } catch (failure: Throwable) {
            Future.failedFuture(failure)
        }
    }

    fun beforeCreate(doctype: String, document: io.vertx.core.json.JsonObject, context: DocumentContext) {
        val chain = behaviors[doctype] ?: return
        chain.primary?.beforeCreate(document, context)
        chain.extensions.forEach { it.beforeCreate(document, context) }
    }

    fun beforeUpdate(
        doctype: String,
        document: io.vertx.core.json.JsonObject,
        current: io.vertx.core.json.JsonObject,
        context: DocumentContext,
    ) {
        val chain = behaviors[doctype] ?: return
        chain.primary?.beforeUpdate(document, current, context)
        chain.extensions.forEach { it.beforeUpdate(document, current, context) }
    }

    fun validate(doctype: String, document: io.vertx.core.json.JsonObject, context: DocumentContext) {
        val chain = behaviors[doctype] ?: return
        chain.primary?.validate(document, context)
        chain.extensions.forEach { it.validate(document, context) }
    }

    fun beforeSave(doctype: String, document: io.vertx.core.json.JsonObject, context: DocumentContext) {
        val chain = behaviors[doctype] ?: return
        chain.primary?.beforeSave(document, context)
        chain.extensions.forEach { it.beforeSave(document, context) }
    }

    companion object {
        private const val EXTENSION_ROOT = "com/ztx/erp/extensions"

        fun discover(
            metadata: MetadataRegistry,
            classLoader: ClassLoader = DocumentBehaviorRegistry::class.java.classLoader,
            additionalClasses: Collection<Class<*>> = emptyList(),
            additionalInstances: Collection<Any> = emptyList(),
        ): DocumentBehaviorRegistry {
            val instancesByClass = additionalInstances.associateBy { it.javaClass }
            val discoveredClasses =
                (discoverExtensionClasses(classLoader) + additionalClasses + additionalInstances.map { it.javaClass })
                    .distinctBy { it.name }
                    .sortedBy { it.name }

            val definitions = metadata.all()
            val definitionsByDoctype = definitions.associateBy { it.doctype }
            val extensionsByDoctype = linkedMapOf<String, MutableList<Pair<Int, DocumentBehaviorExtension>>>()
            val overridesByDoctype = linkedMapOf<String, MutableList<Class<*>>>()

            discoveredClasses.forEach { type ->
                type.getAnnotation(ZExtend::class.java)?.let { declaration ->
                    if (declaration.doctype !in definitionsByDoctype) return@let
                    require(DocumentBehaviorExtension::class.java.isAssignableFrom(type)) {
                        type.name + " 使用 @ZExtend 时必须实现 DocumentBehaviorExtension"
                    }
                    require(!type.isInterface && !Modifier.isAbstract(type.modifiers)) {
                        type.name + " 扩展类必须是可实例化的具体类"
                    }
                    val instance = (instancesByClass[type] ?: instantiate(type)) as DocumentBehaviorExtension
                    extensionsByDoctype.getOrPut(declaration.doctype) { mutableListOf() }
                        .add(declaration.priority to instance)
                }
                type.getAnnotation(ZOverride::class.java)?.let { declaration ->
                    if (declaration.doctype !in definitionsByDoctype) return@let
                    overridesByDoctype.getOrPut(declaration.doctype) { mutableListOf() }.add(type)
                }
            }

            val chains = linkedMapOf<String, BehaviorChain>()
            val routeSources = mutableListOf<Pair<DocumentDefinition, Any>>()
            definitions.forEach { definition ->
                val baseType = conventionClass(definition, classLoader)
                val overrides = overridesByDoctype[definition.doctype].orEmpty()
                require(overrides.size <= 1) {
                    definition.doctype + " 存在多个 @ZOverride：" + overrides.joinToString { it.name }
                }
                val selectedType =
                    overrides.singleOrNull()?.also { overrideType ->
                        require(baseType != null) {
                            definition.doctype + " 声明了 @ZOverride，但默认业务类不存在"
                        }
                        require(baseType.isAssignableFrom(overrideType) && overrideType != baseType) {
                            overrideType.name + " 必须继承 " + baseType.name
                        }
                    } ?: baseType

                val primary =
                    selectedType?.let { type ->
                        require(DocumentBehavior::class.java.isAssignableFrom(type)) {
                            type.name + " 必须实现 DocumentBehavior"
                        }
                        (instancesByClass[type] ?: instantiate(type)) as DocumentBehavior
                    }
                val extensions =
                    extensionsByDoctype[definition.doctype].orEmpty()
                        .sortedWith(compareBy<Pair<Int, DocumentBehaviorExtension>> { it.first }.thenBy { it.second.javaClass.name })
                        .map { it.second }

                if (primary != null || extensions.isNotEmpty()) {
                    chains[definition.doctype] = BehaviorChain(primary, extensions)
                }
                primary?.let { routeSources += definition to it }
                extensions.forEach { routeSources += definition to it }
            }

            val routes = mutableListOf<RegisteredBusinessRoute>()
            val routeKeys = mutableSetOf<Pair<String, String>>()
            routeSources.forEach { (definition, target) ->
                target.javaClass.methods.forEach methodLoop@{ method ->
                    val declaration = method.getAnnotation(ZRoute::class.java) ?: return@methodLoop
                    val httpMethod = declaration.method.uppercase()
                    require(httpMethod in setOf("GET", "POST", "PUT", "PATCH", "DELETE")) {
                        target.javaClass.name + "." + method.name + " 的 HTTP 方法无效：" + declaration.method
                    }
                    val reservedPrefixes = listOf("/api/v1/documents", "/api/v1/metadata")
                    require(
                        declaration.path.startsWith("/api/") &&
                            !declaration.path.contains("//") &&
                            !declaration.path.endsWith("/") &&
                            !declaration.path.contains("?") &&
                            !declaration.path.contains("#") &&
                            reservedPrefixes.none { declaration.path == it || declaration.path.startsWith(it + "/") } &&
                            declaration.path.split("/").all { segment ->
                                !segment.startsWith(":") || segment.drop(1).matches(Regex("[A-Za-z][A-Za-z0-9_]*"))
                            },
                    ) {
                        target.javaClass.name + "." + method.name + " 的路由路径无效：" + declaration.path
                    }
                    require(method.parameterTypes.contentEquals(arrayOf(ApiContext::class.java))) {
                        target.javaClass.name + "." + method.name + " 必须且只能接收一个 ApiContext 参数"
                    }
                    require(Future::class.java.isAssignableFrom(method.returnType)) {
                        target.javaClass.name + "." + method.name + " 必须返回 Future<JsonObject>"
                    }
                    val genericReturn = method.genericReturnType as? ParameterizedType
                    require(genericReturn?.actualTypeArguments?.singleOrNull() == JsonObject::class.java) {
                        target.javaClass.name + "." + method.name + " 的返回类型必须精确为 Future<JsonObject>"
                    }
                    require(!Modifier.isStatic(method.modifiers)) {
                        target.javaClass.name + "." + method.name + " 不能是 static 方法"
                    }
                    val actionName = declaration.permission.ifBlank { method.name }
                    require(actionName.matches(Regex("[A-Za-z][A-Za-z0-9_]*"))) {
                        target.javaClass.name + "." + method.name + " 的权限标识无效：" + declaration.permission
                    }
                    val key = httpMethod to declaration.path
                    require(routeKeys.add(key)) {
                        "自定义 API 路由冲突：" + httpMethod + " " + declaration.path
                    }
                    routes += RegisteredBusinessRoute(definition, actionName, httpMethod, declaration.path, target, method)
                }
            }

            return DocumentBehaviorRegistry(chains, routes.sortedWith(compareBy({ it.path }, { it.method })))
        }

        private fun conventionClass(definition: DocumentDefinition, classLoader: ClassLoader): Class<*>? {
            if (definition.module.isBlank()) return null
            val module = packageSegment(definition.module)
            val documentPackage = packageSegment(definition.name)
            val className = pascalCase(definition.doctype)
            val qualifiedName = "com.ztx.erp." + module + "." + documentPackage + "." + className
            return try {
                Class.forName(qualifiedName, false, classLoader)
            } catch (_: ClassNotFoundException) {
                null
            }
        }

        private fun packageSegment(value: String): String =
            value.lowercase().replace(Regex("[^a-z0-9]"), "")

        private fun pascalCase(value: String): String =
            value.split(Regex("[^A-Za-z0-9]+"))
                .filter { it.isNotBlank() }
                .joinToString("") { part -> part.replaceFirstChar { it.uppercase() } }

        private fun instantiate(type: Class<*>): Any =
            try {
                type.getDeclaredConstructor().newInstance()
            } catch (failure: Exception) {
                throw IllegalArgumentException(type.name + " 必须提供无参构造函数", failure)
            }

        private fun discoverExtensionClasses(classLoader: ClassLoader): List<Class<*>> {
            val classNames = linkedSetOf<String>()
            val resources =
                sequenceOf(
                    classLoader.getResources(EXTENSION_ROOT),
                    classLoader.getResources(EXTENSION_ROOT + "/"),
                )
            resources.forEach { enumeration ->
                while (enumeration.hasMoreElements()) {
                    val resource = enumeration.nextElement()
                    when (resource.protocol) {
                        "file" -> {
                            val root = Paths.get(resource.toURI())
                            if (Files.isDirectory(root)) {
                                Files.walk(root).use { paths ->
                                    paths.filter { Files.isRegularFile(it) && it.toString().endsWith(".class") }
                                        .forEach { file ->
                                            val relative = root.relativize(file).toString().replace('\\', '/')
                                            classNames += (EXTENSION_ROOT + "/" + relative).removeSuffix(".class").replace('/', '.')
                                        }
                                }
                            }
                        }
                        "jar" -> {
                            val connection = resource.openConnection() as JarURLConnection
                            connection.useCaches = false
                            val jar: JarFile = connection.jarFile
                            try {
                                val entries = jar.entries()
                                while (entries.hasMoreElements()) {
                                    val entry = entries.nextElement()
                                    if (!entry.isDirectory && entry.name.startsWith(EXTENSION_ROOT + "/") &&
                                        entry.name.endsWith(".class")
                                    ) {
                                        classNames += entry.name.removeSuffix(".class").replace('/', '.')
                                    }
                                }
                            } finally {
                                jar.close()
                            }
                        }
                    }
                }
            }
            return classNames.asSequence()
                .filterNot { it.contains('$') || it.endsWith("package-info") || it.endsWith("module-info") }
                .mapNotNull { name ->
                    try {
                        Class.forName(name, false, classLoader)
                    } catch (_: LinkageError) {
                        null
                    } catch (_: ClassNotFoundException) {
                        null
                    }
                }.toList()
        }
    }
}
