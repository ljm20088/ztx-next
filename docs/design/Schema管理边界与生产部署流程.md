# Schema 管理边界与生产部署流程

## 1. 管理职责

| 对象 | 管理方 | 规则 |
|---|---|---|
| platform 系统表、Schema State、Flyway 历史 | Flyway | 只通过新的版本迁移演进；已执行迁移不可修改 |
| 现有 DocType 表的历史初始结构 | V2–V5 历史 Flyway 迁移 | 保留历史，不回写或改写已发布迁移 |
| DocType 主表、子表及元数据字段 | Metadata Schema Synchronizer | 根据已注册 Metadata 规划并同步安全的新增结构 |
| 运行时数据库结构检查 | SchemaSynchronizer.validate | 只读；检查 Metadata 指纹、表、列、类型容量、可空性和索引是否存在 |

V2–V5 是原型早期建立的历史业务表基线。它们保持不可变；后续新增的普通 DocType 不应再为每个 DocType 编写专属 Flyway 建表 SQL，而应由 Metadata Schema Synchronizer 负责创建。已有表由 Synchronizer 按 Metadata 校验和补齐安全的增量结构。

Flyway 与 Metadata Synchronizer 不应共同维护同一项后续业务结构变更：Flyway 负责平台级、系统级版本迁移；Metadata Synchronizer 负责 DocType 元数据驱动的表结构。

## 2. 执行模式

开发环境默认：

- `ZTX_FLYWAY_MODE=migrate`
- `ZTX_SCHEMA_SYNC_MODE=apply`

生产环境默认：

- `ZTX_FLYWAY_MODE=validate`
- `ZTX_SCHEMA_SYNC_MODE=validate`

部署前可使用 `ZTX_SCHEMA_SYNC_MODE=plan` 输出只读结构差异，不执行 DDL。

生产服务普通启动只验证数据库，不自动执行迁移或 DDL。验证发现 Metadata 已变化、表/列缺失、列类型容量不兼容、可空性不匹配或索引缺失时，启动失败并提示先执行部署准备任务。

## 3. 生产部署

先预览差异：

```bash
ZTX_PROFILE=prod ZTX_SCHEMA_SYNC_MODE=plan ./gradlew run --args='--prepare'
```

确认差异后，在发布窗口或独立部署 Job 中执行：

```bash
ZTX_PROFILE=prod \
ZTX_FLYWAY_MODE=migrate \
ZTX_SCHEMA_SYNC_MODE=apply \
./gradlew run --args='--prepare'
```

`--prepare` 只运行 Flyway 和 Metadata Schema Synchronizer，成功后退出，不启动 HTTP Server。`plan` 模式只读输出差异；`apply` 才会执行 DDL。部署准备成功后，再以默认只读校验模式启动服务：

```bash
ZTX_PROFILE=prod ./gradlew run
```

## 4. 安全演进规则

- 新增可空列，或新增具有安全默认值的列，可以幂等同步。
- 已有 `VARCHAR(n)` 列扩展为 `TEXT` 属于安全容量扩展，可自动执行；反向缩短长度或改为更窄类型必须显式迁移。
- 对已有数据的表新增无默认值必填列时，必须先提供显式数据迁移。
- 删除字段/子表、改变字段类型或关联目标、改变必填属性、修改表映射等可能丢失数据的变化必须显式迁移。
- 列长度/数值精度容量不足、可空性与 Metadata 不一致、表/列/索引缺失时，生产只读校验必须失败。
- Schema Synchronizer 在一个 PostgreSQL 事务中执行，并使用 advisory transaction lock 串行化部署操作；失败时回滚 DDL 和 Schema State。
- Schema State 保存 Metadata 版本、指纹和快照。生产校验要求当前 Metadata 指纹与最后一次成功部署一致。

## 5. 验证要求

CI 使用真实 PostgreSQL 验证：

1. 正常同步后，生产 validate 成功。
2. 重复执行 apply 不改变 Flyway 历史记录，且 Schema State 数量稳定。
3. 生产 validate 不创建或修改数据库对象。
4. 删除一个 Metadata 管理的索引后，生产 validate 必须失败且索引仍保持缺失。
5. 显式执行 apply 后，缺失索引被恢复；再次执行生产 validate 成功。
6. Flyway 已应用迁移的历史记录不因 Schema Synchronizer 执行而改变。

## 6. 开发环境 Metadata 热更新边界

开发环境可监控工作区 \`apps/**/*.json\` 并热更新纯 Runtime Metadata，不执行数据库结构变更。热更新发布前必须校验新旧 Metadata 的数据库结构兼容性；字段 / 表结构变化仍先经过本文件规定的 Schema Plan 与同步流程。生产环境不启用文件监听，发布仍采用受控部署准备和启动校验。
