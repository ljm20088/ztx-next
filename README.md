# ZTX Next · 采购订单架构验证原型

本仓库用于独立验证 ZTX 新一代低代码 ERP 的架构候选方案，不是旧版 ZTX 的直接重构，也不是完整采购管理模块。

## 技术基线

以 ljm20088/ztx 的实际稳定配置为基准：JDK 21、Kotlin 2.4.21、Gradle 9.7.0、Vert.x 5.2.3、PostgreSQL 18.6 with Flyway-managed platform bootstrap migration；Node.js 26.13.1、pnpm 12.18.0、Vue 3.5.45、Vue Router 5.5.0、Pinia 4.1.0、Vite 8.3.8、TypeScript 6.0.3、Vitest 5.1.0、Playwright 依赖声明沿用旧项目的 ^1.56.1，锁文件解析为 1.65.1。

前端工作区复用旧 ZTX 的暖棕色主题、字体与字号、紧凑信息密度和工作区标签交互。此仓库独立维护实现，不在运行时引用旧仓库。

## 本地运行

要求 JDK 21、Gradle 9.7.0、Node.js 26.13.1、pnpm 12.18.0 和 Docker Compose。

    ./ztx dev

访问 http://localhost:5173；服务端健康检查为 http://localhost:8080/health/ready。

开发环境使用 `application.yaml` + `application-dev.yaml`；生产环境使用 `application.yaml` + `application-prod.yaml`。通过 `ZTX_PROFILE=prod` 选择生产配置，数据库凭据和连接参数应通过环境变量注入，不在生产配置文件中保存默认密码。

停止环境：

    ./ztx stop

## 验证

    ./gradlew ktlintCheck test
    ./gradlew ktlintFormat # 按需格式化 Kotlin 代码
    cd frontend && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test && pnpm build && pnpm test:e2e

当前 S0 仅提供健康检查、采购订单元数据加载与最小工作区。后续 Issue 将逐步实现真实 CRUD、权限、事务、扩展和跨单据流程。
