# ZTX Next · 采购订单架构验证原型

本仓库用于独立验证 ZTX 新一代低代码 ERP 的架构候选方案，不是旧版 ZTX 的直接重构，也不是完整采购管理模块。

## 技术基线

以 ljm20088/ztx 的实际稳定配置为基准：JDK 21、Kotlin 2.4.21、Gradle 9.7.0、Vert.x 5.2.3、PostgreSQL 18.6 with Flyway-managed platform bootstrap migration；Node.js 26.13.1、pnpm 12.18.0、Vue 3.5.45、Vue Router 5.5.0、Pinia 4.1.0、Vite 8.3.8、TypeScript 6.0.3、Vitest 5.1.0、Playwright 依赖声明沿用旧项目的 ^1.56.1，锁文件解析为 1.65.1。

前端工作区复用旧 ZTX 的暖棕色主题、字体与字号、紧凑信息密度和工作区标签交互。此仓库独立维护实现，不在运行时引用旧仓库。

## 本地运行

要求 JDK 21、Gradle 9.7.0 Wrapper、Node.js 26.13.1、pnpm 12.18.0 和 Docker Compose。

### 一键启动（推荐）

在仓库根目录执行：

```bash
./ztx dev
```

访问：

- 前端：http://localhost:5173
- 后端健康检查：http://localhost:8080/health/ready

停止全部服务：

```bash
./ztx stop
```

查看服务状态：

```bash
./ztx status
```

### 手动分步启动（不使用 ztx 脚本）

如果需要分别调试数据库、后端或前端，可以在三个独立终端中按以下顺序启动。以下命令均从仓库根目录开始，只有启动前端时才进入 `frontend` 目录。

**终端一：启动 PostgreSQL**

```bash
docker compose up -d --wait postgres
# 已有 Docker 数据卷不会自动重跑 initdb 脚本，需显式幂等补建控制面数据库。
docker compose exec -T postgres sh /docker-entrypoint-initdb.d/01-create-platform-database.sh
```

**终端二：启动 Kotlin / Vert.x 后端**

```bash
./gradlew run
```

后端默认使用开发配置 `application.yaml` + `application-dev.yaml`，监听 8080 端口。也可以显式指定：

```bash
ZTX_PROFILE=dev ./gradlew run
```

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

平台控制面数据库与业务数据库分离：开发环境默认使用 `ztx_platform` 和 `ztx_erp`。Docker Compose 会在首次初始化时创建两个数据库；已有数据卷也会在 `./ztx dev` 启动时幂等补建控制面数据库。需要覆盖配置时，可通过 `ZTX_PLATFORM_POSTGRES_DB` 单独指定控制面数据库名；`POSTGRES_HOST`、`POSTGRES_PORT`、`POSTGRES_USER`、`POSTGRES_PASSWORD` 仍由当前 PostgreSQL 实例共享，业务数据库名通过 `POSTGRES_DB` 指定。

### 配置文件

开发环境使用 `application.yaml` + `application-dev.yaml`；生产环境使用 `application.yaml` + `application-prod.yaml`。通过 `ZTX_PROFILE=prod` 选择生产配置。生产环境默认 `ZTX_FLYWAY_MODE=validate`、`ZTX_SCHEMA_SYNC_MODE=validate`：普通服务启动只校验已部署的数据库迁移和 DocType 结构，不自动修改数据库。

首次部署或发布包含数据库变更的版本时，先查看结构差异，再执行受控准备任务，最后启动服务。

只读预览（不修改数据库）：

```bash
ZTX_PROFILE=prod ZTX_SCHEMA_SYNC_MODE=plan ./gradlew run --args='--prepare'
```

确认差异后，在部署 Job 中显式授权执行迁移和结构同步：

```bash
ZTX_PROFILE=prod \
ZTX_FLYWAY_MODE=migrate \
ZTX_SCHEMA_SYNC_MODE=apply \
./gradlew run --args='--prepare'
```

准备任务只执行 Flyway 版本迁移和 Metadata Schema Synchronizer，不启动 HTTP Server。准备成功后，正常启动生产服务：

```bash
ZTX_PROFILE=prod ./gradlew run
```

`ZTX_FLYWAY_MODE` 只允许 `migrate` / `validate`；`ZTX_SCHEMA_SYNC_MODE` 只允许 `plan` / `apply` / `validate`。生产部署必须显式授权写入模式。生产环境的数据库凭据和连接参数应通过环境变量注入，不在生产配置文件中保存默认密码。执行上述命令前，需确保 `POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD` 已导出；平台数据库名默认来自 `application-prod.yaml` 的 `platform-database.name`，只有需要覆盖时才设置 `ZTX_PLATFORM_POSTGRES_DB`。两个数据库必须预先存在且名称不同。如数据库不在本机，还需设置 `POSTGRES_HOST` 和 `POSTGRES_PORT`。 当前平台租户开通由后端使用 `POSTGRES_USER` 对应账号执行 `CREATE DATABASE`，因此该 PostgreSQL 账号需要 `CREATEDB` 权限。当前原型的平台库、业务库和新租户库仍复用同一套数据库连接凭据；正式部署前应结合数据库权限策略评估是否拆分数据库管理账号与应用运行账号。

平台管理员首次初始化只允许通过服务器本机或 SSH 本地端口转发访问。生产环境启用 `HttpOnly`、`SameSite=Strict` 和 `Secure` 会话 Cookie，平台 HTTPS 入口应直接提供 TLS。需要启用 MFA 时，先生成至少 32 字节随机密钥（例如 `openssl rand -hex 32`），通过 `ZTX_MFA_ENCRYPTION_KEY` 安全注入服务，或配置在未提交到版本库的 `security.mfa-encryption-key` 中；此密钥必须在服务重启和部署后保持不变，丢失后无法解密已保存的 MFA 密钥。未配置该密钥时，平台管理员登录和会话仍可使用，但无法开始 MFA 绑定。

## 业务演示数据

开发环境启动并完成数据库迁移后，在仓库根目录执行：

```bash
./gradlew demoDataSeed
```

生成基础演示数据：供应商 8 条、物料 12 条、采购订单 24 张（每张 2 条明细）。数据通过 Document Runtime 创建，可用于采购订单列表、筛选和表单体验；重复执行不会重复创建。

仅在本机开发数据库执行。任务要求 `ZTX_PROFILE=dev`，数据库主机为本机，数据库名为 `ztx_erp` 或 `ztx_erp_test`；生产及其他 profile 会拒绝执行。无需设置额外演示数据开关。

如需清理本演示数据集：

```bash
./gradlew demoDataReset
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
