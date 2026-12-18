# ZTX UI 组件使用规范

## 基本原则

**UI 组件优先，精简代码为荣。**

所有业务页面必须优先使用 `@ztx/ui` 提供的 ZTX UI 组件。页面可以编写业务布局和业务专属展示，但不得重复实现组件库已有的基础控件或通用交互。

前后端均应优先复用已有能力，保持实现简洁，避免重复代码、无必要的抽象和过度设计。不要为了减少行数牺牲可读性、可测试性、安全性或性能。

## 组件选择

| 需求 | 组件 |
|---|---|
| 操作按钮 | `ZButton` |
| 仅图标的按钮 | `ZIconButton` |
| 文本、密码、验证码等输入 | `ZInput`、`ZPasswordInput` |
| 数量、单价、金额和小数 | `ZInputNumber` |
| 表单字段标签与提示 | `ZFormField` |
| 成功、错误和一般反馈 | `ZAlert`、`ZToast` |
| 业务状态与计数提醒 | `ZStatusTag`、`ZBadge` |
| 静态表格与交互数据表格 | `ZTable`、`ZDataGrid` |
| 分页与初次加载占位 | `ZPagination`、`ZSkeleton` |
| 图标与提示 | `ZIcon`、`ZTooltip`（由 `ZIconButton` 内部使用） |

## 组件职责边界与能力契约

### 表格、分页和状态展示

- `ZTable` 是轻量语义表格，负责表格结构与基础样式；不承担排序、行选择、列宽调整或分页状态。
- `ZDataGrid` 是交互式数据表格，基于 TanStack Table 管理本地排序、筛选、选择、列宽和本地分页。它不接管业务页面的远程查询。
- `ZPagination` 是受控展示组件，只发出 `update:page` 与 `update:pageSize`。远程分页由 `ListView` 负责请求和状态；`ZDataGrid` 的本地分页由表格实例负责。两者复用分页 UI，但不共享数据请求所有权。
- `ZBadge` 用于计数、提醒和轻量标签；`ZStatusTag` 用于业务状态，负责状态色语义映射并组合 `ZBadge`。两者职责不同，不应合并。
- `ZSkeleton` 只用于具有明确布局占位需求的初次加载；空结果、错误和一般加载反馈仍由 `ZEmptyState` 表达，不要把所有页面统一替换成骨架屏。

### 输入与选择器

- `ZInput` 面向文本类输入。原生 `readonly`、`required`、`inputmode`、`autocomplete` 等属性通过属性透传落到实际输入元素；密码场景优先使用 `ZPasswordInput`。
- `ZInputNumber` 用于数量、单价、金额和小数。模型以十进制字符串表达，空字符串与 `"0"` 保持区分；精度、千分位展示和步进不通过 JavaScript 浮点数做业务计算。业务计算和持久化精度仍由 Metadata / Runtime / 服务端负责。
- `ZInput` 当前不提供 prefix / suffix 和清空按钮 API：现有真实消费者没有一致的对应交互，不能为补齐品类而增加未使用的插槽或按钮。确有业务场景时再扩展。
- `ZSelect` 用于本地静态选项；空值选项可表达“请选择 / 清空”。远程关联检索由 `ZLinkSelect` 负责，它已提供加载状态和搜索，不把两种组件强行合并，也不为尚无消费者的分组 / 通用异步 Select 增加 API。
- `ZCheckbox` 的模型仍为布尔值；`indeterminate` 只控制混合展示与无障碍语义；`compact` 用于 DataGrid 等密集表格，取消默认表单最小高度，不引入 true-value / false-value。普通表单默认仍保留触控热区。
- `ZRadio` 面向原生单选项。当前业务表单没有真实的分组单选消费者，因此暂不新增空壳 `ZRadioGroup`；出现真实表单场景时再统一容器与键盘行为。

### 通知与反馈

- `ZButton` 已提供 primary / secondary / ghost / danger 语义以及 `loading` 状态。图标通过默认插槽放置，加载文案由业务调用方提供。
- `ZAlert` 是页面内联反馈，不承担自动关闭或通知队列；全局短时通知使用 `ZToast` / `ZToastViewport`。Promise 通知门面应归通知服务层，不在展示组件中另建一套。
- 是否增加标题、可关闭或更多操作能力，应由真实消费者决定；不要仅为追求组件 API 对称而增加可选属性。

### 图标与样式扩展

图标尺寸统一使用少量尺寸档位，图标大小与按钮热区分开治理：

| 档位 | Token | 尺寸 |
|---|---|---:|
| xs | `--ztx-icon-size-xs` | 12px |
| sm | `--ztx-icon-size-sm` | 14px |
| md | `--ztx-icon-size-md` | 16px |
| lg | `--ztx-icon-size-lg` | 18px |
| xl | `--ztx-icon-size-xl` | 20px |

`ZIcon` 可接收档位名或显式数字以兼容旧调用；常规图标按钮的直接 SVG 使用 md 尺寸。只有确有视觉层级需要时才使用更大档位。

组件样式扩展遵循以下顺序：

1. 优先使用组件公开的 `variant`、`tone`、`size`、`disabled`、`invalid` 等语义属性。
2. 其次使用主题 Token（`--ztx-*`）调整全局视觉，不在业务页面复制基础控件样式。
3. `class` / `style` 和 ARIA 属性应落在组件语义对应的根节点或实际控件；复合组件以各自 props / 文档为准，不假定所有属性都落到同一层。
4. 不依赖未公开的内部 DOM 结构，不用 `!important` 覆盖组件内部样式。确需新增稳定定制点时，先在组件中声明公开 Token 或属性，再由消费者使用。

`ZFormField` 的必填星号是装饰内容（`aria-hidden`）；它本身不替代输入控件的必填语义。调用方必须把 `required` 传给实际的 `ZInput`、`ZInputNumber`、`ZSelect`、`ZDatePicker` 等控件。Metadata 表单及采购订单明细应在真实输入元素上提供该属性。

## 页面与组件的职责

- 组件库负责基础控件的外观、尺寸、状态、可访问性和通用交互。
- 业务页面负责业务状态、业务规则、页面布局和专属展示。
- 多个页面确实存在相同的展示或交互时，再提取复用组件。
- 不要为只使用一次的业务展示创建没有复用价值的抽象。
- 业务页面不得直接依赖 Reka UI 等底层第三方组件 API；第三方原语只能由 ZTX UI 适配层使用。

## 示例

```vue
<script setup lang="ts">
import { ZAlert, ZButton, ZFormField, ZInput } from '@ztx/ui'
import { ref } from 'vue'

const username = ref('')
const error = ref('')
</script>

<template>
  <form>
    <ZFormField label="用户名" field-id="username" required>
      <ZInput id="username" v-model="username" required autocomplete="username" />
    </ZFormField>
    <ZAlert v-if="error" tone="error" role="alert">{{ error }}</ZAlert>
    <ZButton type="submit">保存</ZButton>
  </form>
</template>
```

## 组件变更要求

- 优先扩展已有组件 API，不重复造轮子。
- 新增组件应有明确复用场景、稳定 API 和组件测试。
- 变更基础视觉或交互时，应检查所有使用页面并运行组件测试、前端构建及 Playwright 回归。
