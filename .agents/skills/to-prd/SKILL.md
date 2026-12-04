---
name: to-prd
description: 将用户需求、讨论结果和代码库信息整理为清晰、可追溯、可验收的产品需求文档（PRD）。
---

# 生成产品需求文档

将已澄清的用户需求转化为可实施、可验证且可追溯的 PRD。

## 工作流程

1. **收集输入**：读取用户需求、`grill-me` 决策记录、现有 PRD、相关 Issue 和代码库事实。
2. **读取术语**：先读取项目通用语言 `docs/glossary/PROJECT_GLOSSARY.md`（若路径不存在，检查仓库现有术语文档；没有则提出建立，不要假定术语）。
3. **分析需求**：明确问题、目标用户、场景、业务价值、规则、边界和非功能需求；区分事实、假设和待确认事项。
4. **检查追溯**：为用户故事、验收标准和重要 BDD 场景分配稳定 ID，并建立关联。
5. **编写 PRD**：按需求复杂度组织内容，不为填模板而添加无意义章节。
6. **自检并审核**：检查术语一致、需求无矛盾、验收可验证、BDD 覆盖关键行为；先提交完整草稿供用户确认。

## 编写规则

- PRD 描述用户需要什么及其原因，不提前把实现方案写成用户需求。
- User Story 使用“作为…我希望…以便…”表达角色、目标和价值。
- 核心需求必须有可验证的 Acceptance Criteria，覆盖重要正常、异常、权限和业务边界。
- 重要业务行为使用 Given-When-Then 描述；BDD 表达可观察行为，不描述内部实现。
- BDD 与 Acceptance Criteria 建立引用关系；不要求每个 AC 都机械地产生一个场景。
- 记录项目术语库中尚未收录的新术语及建议定义；未经用户确认不得擅自修改共享术语库。
- 区分已确认需求、设计建议、技术约束和开放问题。
- 明确范围、不包含内容、依赖和风险；只在确有必要时记录模块/API/数据设计。
- 不强制特定架构、分层模式或技术实现。

## PRD 建议结构

1. Problem / Goals
2. Users & User Stories
3. Functional Requirements & Business Rules
4. Acceptance Criteria
5. BDD Scenarios
6. Constraints / Design Decisions（适用时）
7. Non-functional Requirements（适用时）
8. Scope / Out of Scope
9. Dependencies, Risks & Open Questions
10. Terminology Changes（有新增或变更时）

## 输出与交接

- 输出完整 PRD 草稿，标记待确认项；用户确认后才视为基线。
- PRD 确认后交给 `prd-to-issues` 拆分，不在本技能中创建开发 Issues。
- 实施或验收发现上游需求问题时，按工程工作流反馈并修订；保留需求变更记录，不静默覆盖已确认决策。

遵循 [工程工作流约定](../ENGINEERING_WORKFLOW.md)。
