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

开发环境的数据库默认连接参数与 Docker Compose 保持一致。需要覆盖配置时，可通过环境变量设置 `POSTGRES_HOST`、`POSTGRES_PORT`、`POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD` 和 `ZTX_HTTP_PORT`。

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

`ZTX_FLYWAY_MODE` 只允许 `migrate` / `validate`；`ZTX_SCHEMA_SYNC_MODE` 只允许 `plan` / `apply` / `validate`。生产部署必须显式授权写入模式。生产环境的数据库凭据和连接参数应通过环境变量注入，不在生产配置文件中保存默认密码。执行上述命令前，需确保 `POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD` 已导出；如数据库不在本机，还需设置 `POSTGRES_HOST` 和 `POSTGRES_PORT`。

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
