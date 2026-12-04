---
name: prd-to-issues
description: 将已确认的 PRD 拆分为可独立实施、可验证且可追溯的 GitHub Issues，采用垂直切片和 Tracer Bullet 方法。
---

# PRD 拆分为 GitHub Issues

以用户确认的 PRD 为需求基线，拆分可交付的垂直切片，并保持需求、BDD、Issue 和测试之间的追溯关系。

## 工作流程

### 1. 获取与检查

- 请用户提供 PRD Issue 或文档位置；上下文不足时读取完整 PRD 及相关评论。
- 阅读项目术语库和工程工作流约定。
- 检查现有代码、Issue、实现状态和依赖，避免重复拆分。
- 发现需求冲突或重大歧义时先确认；不得擅自修改父 PRD。

### 2. 拆分垂直切片

- 每个 Issue 描述一个可交付能力，尽可能贯穿所需数据库、API、UI 和测试，不按技术层机械拆分。
- 明确范围、非范围、真实前置依赖和交付条件；依赖图必须无环。
- 保留 PRD 的 User Story、AC、BDD ID 和原文/章节链接，不重复改写需求。
- 基础设施或跨功能 QA 可独立成 Issue，但不得制造无必要的串行依赖。

### 3. 定义验证方式

- 为每个 Issue 选择适当的单元、集成、API、前端、BDD 和 E2E 验证；说明关键覆盖点，不机械罗列所有测试类型。
- 引用上游 BDD；发现业务场景缺失时提出补充并先确认是否改变需求。
- 判断是否需要人工验收。只对视觉、易用性、真实业务体验或自动化难以判断的结果安排人工验收。
- 需要人工验收时，只定义验收目标和关注点；具体入口、操作步骤、测试数据及执行证据由 `do-work` 在实现完成后根据实际产品生成。
- 不需要人工验收时写明原因。不得让用户重复执行自动化已充分覆盖的技术检查。

### 4. 用户审核

逐项展示标题、类型（HITL / AFK）、需求追溯 ID、交付范围、依赖、验收标准、测试策略及人工验收要求。与用户确认粒度和依赖；未经批准不得创建 Issues。

HITL / AFK 表示是否需要人在决策或交付环节介入，不等同于是否需要人工测试。

### 5. 创建与核验

用户批准后按依赖顺序使用 `gh issue create` 创建 Issues。保留 PRD 原文，只在 Issue 中引用文档和章节。创建后检查内容、标签、依赖、追溯关系及父 PRD 未被修改。

## Issue 模板

```markdown
### Parent PRD
#<prd-issue-number> / <PRD link>

### Traceability
- User Stories: US-xx
- Acceptance Criteria: AC-xx
- BDD: BDD-xx

### What to build
本 Issue 交付的完整能力。

### Scope
- Included:
- Out of scope:

### Acceptance Criteria
- [ ] 可观察、可验证的完成条件。

### Test Strategy
说明适用的单元 / 集成 / API / 前端 / E2E 测试及关键覆盖点；引用 BDD ID。

### Manual Acceptance
Required: Yes / No
- 目标与关注点：
- 不需要时说明原因。
具体操作步骤和测试数据由 do-work 在实现后生成。

### Definition of Done
- [ ] 实现符合范围和验收标准。
- [ ] 相关自动化测试通过，结果有证据。
- [ ] 适用的人工验收完成，反馈已处理或明确记录。
- [ ] 必要文档及追溯信息已更新。

### Blocked by
- #<issue-number> / None

### BDD Scenarios
引用 PRD 中相关场景，不复制或改变原始业务规则。
```

## 执行约束

- 不修改或关闭父 PRD；不在用户批准前创建 Issues。
- 不重复拆分已实现内容，不把无关能力塞入同一 Issue。
- 每个 Issue 都必须可独立理解、实施和验证。
- 创建后报告 Issue 编号、标题、类型、依赖及追溯关系。

遵循 [工程工作流约定](../ENGINEERING_WORKFLOW.md)。
