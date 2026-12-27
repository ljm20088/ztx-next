# ZTX Next · 采购订单架构验证原型

本仓库用于独立验证 ZTX 新一代低代码 ERP 的架构候选方案，不是旧版 ZTX 的直接重构，也不是完整采购管理模块。

## 技术基线

以 ljm20088/ztx 的实际稳定配置为基准：JDK 21、Kotlin 2.4.21、Gradle 9.7.0、Vert.x 5.2.3、PostgreSQL 18.6 with Flyway migrations for platform and tenant databases；Node.js 26.13.1、pnpm 12.18.0、Vue 3.5.45、Vue Router 5.5.0、Pinia 4.1.0、Vite 8.3.8、TypeScript 6.0.3、Vitest 5.1.0、Playwright 依赖声明沿用旧项目的 ^1.56.1，锁文件解析为 1.65.1。

前端工作区复用旧 ZTX 的暖棕色主题、字体与字号、紧凑信息密度和工作区标签交互。此仓库独立维护实现，不在运行时引用旧仓库。

## 本地运行

要求 JDK 21、Gradle 9.7.0 Wrapper、Node.js 26.13.1、pnpm 12.18.0 和 Docker Compose。

### 本地启动

后端以 Gradle Wrapper 作为标准启动入口：`./gradlew run`。前端单独使用 Vite 启动。

如果需要分别调试数据库、后端或前端，可以在三个独立终端中按以下顺序启动。以下命令均从仓库根目录开始，只有启动前端时才进入 `frontend` 目录。

**终端一：启动 PostgreSQL**

```bash
docker compose up -d --wait postgres
```

**终端二：启动 Kotlin / Vert.x 后端**

```bash
./gradlew run
```

后端默认使用开发配置 `application.yaml` + `application-dev.yaml`，监听 8080 端口。`./gradlew run` 只连接 PostgreSQL 内置的 `postgres` maintenance database，并自动创建缺失的 `ztx_platform`，不需要预先创建默认业务数据库或执行初始化脚本。

**终端三：启动 Vue / Vite 前端**

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

前端访问 http://localhost:5173，后端健康检查地址为 http://localhost:8080/health/ready。

手动停止时，在前端和后端各自的终端按 `Ctrl+C`，然后停止数据库：

```bash
# 在仓库根目录执行
docker compose stop postgres
```

ZTX 只保留平台控制面数据库作为启动依赖，开发环境默认名称为 `ztx_platform`。PostgreSQL 自带的 `postgres` maintenance database 仅用于创建平台数据库和租户数据库，不承载 ZTX 业务数据。平台管理员开通租户时，系统根据平台注册表生成租户数据库名并创建独立数据库；租户数据库的结构由 Flyway 和 Metadata Schema Synchronizer 在开通过程中初始化。应用不再配置或连接固定的默认业务数据库。

### 配置文件

开发环境使用 `application.yaml` + `application-dev.yaml`；生产环境使用 `application.yaml` + `application-prod.yaml`。通过 `ZTX_PROFILE=prod` 选择生产配置。生产环境默认 `ZTX_FLYWAY_MODE=validate`：普通服务启动只校验平台控制面数据库迁移，不自动修改数据库。

生产环境首次部署或发布包含平台数据库迁移的版本时，在部署 Job 中显式授权执行迁移：

```bash
ZTX_PROFILE=prod ZTX_FLYWAY_MODE=migrate ./gradlew run --args='--prepare'
```

准备任务默认只执行平台控制面 Flyway 迁移，不启动 HTTP Server。租户数据库在租户开通流程中创建，并由开通流程执行 Flyway 和 Metadata Schema Synchronizer。需要对已登记的 ACTIVE 租户单独执行结构预览或校验时，可显式指定租户数据库名；程序会先向控制面注册表核验该数据库确属 ACTIVE 租户：

```bash
ZTX_PROFILE=prod ZTX_PREPARE_TENANT_DATABASE=ztx_t_acme_12345678 ZTX_SCHEMA_SYNC_MODE=plan ./gradlew run --args='--prepare'
```

只有在受控部署任务中，才将 `ZTX_SCHEMA_SYNC_MODE` 设置为 `apply`，并按需将 `ZTX_FLYWAY_MODE` 设置为 `migrate`。准备成功后，正常启动生产服务：

```bash
ZTX_PROFILE=prod ./gradlew run
```

`ZTX_FLYWAY_MODE` 只允许 `migrate` / `validate`。生产部署必须显式授权迁移写入。普通数据库连接参数统一配置在 `application-prod.yaml`，不通过环境变量重复覆盖。开发环境密码使用 `application-dev.yaml` 中的本地专用默认值，开箱即可运行；生产环境不在 YAML 中保存密码，必须通过 `DATABASE_PASSWORD` 注入。Docker Compose 会将同一个 `DATABASE_PASSWORD` 映射为 PostgreSQL 镜像初始化所需的 `POSTGRES_PASSWORD`。生产环境部署前必须由基础设施预先创建 `platform-database.name` 指定的平台控制面数据库；`postgres` 是 PostgreSQL 内置 maintenance database，无需创建。平台租户开通由后端连接 `postgres` 执行 `CREATE DATABASE`，因此配置的数据库账号需要 `CREATEDB` 权限。平台库和租户库当前复用同一套数据库连接凭据；正式部署前再结合数据库权限策略评估是否拆分数据库管理账号与应用运行账号。

平台管理员首次初始化只允许通过服务器本机或 SSH 本地端口转发访问。生产环境启用 `HttpOnly`、`SameSite=Strict` 和 `Secure` 会话 Cookie，平台 HTTPS 入口应直接提供 TLS。需要启用 MFA 时，先生成至少 32 字节随机密钥（例如 `openssl rand -hex 32`），通过 `ZTX_MFA_ENCRYPTION_KEY` 安全注入服务，或配置在未提交到版本库的 `security.mfa-encryption-key` 中；此密钥必须在服务重启和部署后保持不变，丢失后无法解密已保存的 MFA 密钥。未配置该密钥时，平台管理员登录和会话仍可使用，但无法开始 MFA 绑定。

## 业务演示数据

开发环境启动并完成数据库迁移后，在仓库根目录执行：

```bash
./gradlew demoDataSeed
# 多个 ACTIVE 租户时明确指定目标
./gradlew demoDataSeed -PtenantCode=acme
```

生成基础演示数据：供应商 8 条、物料 12 条、采购订单 24 张（每张 2 条明细）。数据通过 Document Runtime 创建，可用于采购订单列表、筛选和表单体验；重复执行不会重复创建。

仅在本机开发环境执行。任务要求 `ZTX_PROFILE=dev`，数据库主机为本机，并且目标必须是平台注册表中 ACTIVE 状态的租户数据库；生产及其他 profile 会拒绝执行。当前只有一个 ACTIVE 租户时可直接运行；有多个 ACTIVE 租户时，必须通过 `-PtenantCode=租户编码` 明确指定目标。无需设置额外演示数据开关。

如需清理本演示数据集：

```bash
./gradlew demoDataReset
# 多个 ACTIVE 租户时明确指定目标
./gradlew demoDataReset -PtenantCode=acme
```

重置仅删除登记在 `ztx-basic-demo/v1` 数据集中的文档；采购订单明细随父单据级联删除，不会清空数据库或删除其他业务数据。重新体验时再次执行 `demoDataSeed` 即可。

当前演示范围仅包括供应商、物料、采购订单及明细；不包含生产工单、工序、库存、收货或财务数据。账号使用当前开发环境已有的原型登录配置，不由演示数据任务创建或重置。

## 验证

在仓库根目录运行后端测试：

```bash
./gradlew test
```

在 `frontend` 目录运行前端检查：

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

当前 S0 仅提供健康检查、采购订单元数据加载与最小工作区。后续 Issue 将逐步实现真实 CRUD、权限、事务、扩展和跨单据流程。
