package com.ztx.erp.runtime

import java.util.concurrent.atomic.AtomicReference

/**
 * 一次请求应持有同一个快照，不能在请求执行过程中切换 Metadata。
 */
data class MetadataRuntimeSnapshot(
    val metadata: MetadataRegistry,
    val documentRuntime: DocumentRuntime?,
    val behaviors: DocumentBehaviorRegistry,
    val revision: Long = 1,
)

class MetadataRuntimeSnapshots(initial: MetadataRuntimeSnapshot) {
    private val current = AtomicReference(initial)

    fun current(): MetadataRuntimeSnapshot = current.get()

    @Synchronized
    fun publish(candidate: MetadataRuntimeSnapshot): MetadataRuntimeSnapshot {
        val previous = current.get()
        MetadataSnapshotCompatibility.validate(previous.metadata, candidate.metadata)
        require(previous.behaviors === candidate.behaviors) {
            "Metadata 热更新不能替换 Kotlin 业务行为注册表；业务代码变化需要重新构建部署"
        }
        require((previous.documentRuntime == null) == (candidate.documentRuntime == null)) {
            "Metadata 热更新不能改变 Document Runtime 的就绪状态"
        }

        val published = candidate.copy(revision = previous.revision + 1)
        current.set(published)
        return published
    }
}

internal object MetadataSnapshotCompatibility {
    private data class FieldShape(
        val name: String,
        val type: String,
        val required: Boolean,
        val target: String?,
        val unique: Boolean,
    )

    private data class ChildShape(
        val doctype: String,
        val targetName: String,
        val table: String,
        val fields: List<FieldShape>,
    )

    fun validate(previous: MetadataRegistry, next: MetadataRegistry) {
        val previousRoots = previous.all().associateBy { it.doctype }
        val nextRoots = next.all().associateBy { it.doctype }
        if (previousRoots.keys != nextRoots.keys) {
            throw MetadataException(
                "热更新不支持新增或删除 DocType；请先执行 Schema Plan / 数据迁移并重启应用",
                "doctype",
            )
        }

        previousRoots.forEach { (doctype, oldDefinition) ->
            val newDefinition = nextRoots.getValue(doctype)
            if (oldDefinition.table != newDefinition.table) {
                throw MetadataException(
                    "热更新不支持修改数据库表映射；请先执行 Schema Plan / 数据迁移并重启应用",
                    "$doctype.table",
                )
            }
            if (oldDefinition.scope != newDefinition.scope) {
                throw MetadataException(
                    "热更新不支持修改 DocType 作用域；平台/企业数据边界变化需要重新构建部署",
                    "$doctype.scope",
                )
            }
            if (oldDefinition.module != newDefinition.module) {
                throw MetadataException(
                    "热更新不支持修改 module；业务 Kotlin 类和路由需要重新构建部署",
                    "$doctype.module",
                )
            }
            if (fieldShapes(oldDefinition.fields) != fieldShapes(newDefinition.fields)) {
                throw MetadataException(
                    "热更新不支持增删字段、修改字段类型 / 必填 / 唯一 / Link 目标；请先执行 Schema Plan / 数据迁移并重启应用",
                    "$doctype.fields",
                )
            }

            val oldChildren = oldDefinition.children
                .map { child ->
                    ChildShape(child.doctype, child.targetName, child.table, fieldShapes(child.fields))
                }
                .sortedBy { it.doctype }
            val newChildren = newDefinition.children
                .map { child ->
                    ChildShape(child.doctype, child.targetName, child.table, fieldShapes(child.fields))
                }
                .sortedBy { it.doctype }
            if (oldChildren != newChildren) {
                throw MetadataException(
                    "热更新不支持增删子表或修改子表结构；请先执行 Schema Plan / 数据迁移并重启应用",
                    "$doctype.children",
                )
            }
        }
    }

    private fun fieldShapes(fields: List<FieldDefinition>): List<FieldShape> =
        fields.map { field ->
            FieldShape(
                name = field.name,
                type = field.type.metadataValue,
                // Table.required 是父单据层面的明细校验，不对应数据库列约束。
                required = field.required && field.type != FieldType.TABLE,
                target = field.target,
                unique = field.unique,
            )
        }.sortedBy { it.name }
}
