// @ts-expect-error Vitest runs this spec in Node; the browser app tsconfig intentionally excludes Node built-ins.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const theme = readFileSync('../../packages/design-tokens/theme.css', 'utf8')
const appStyles = readFileSync('src/styles/styles.css', 'utf8')
const workspaceHome = readFileSync('src/features/workspace/WorkspaceHome.vue', 'utf8')
const formView = readFileSync('src/runtime/document/views/FormView.vue', 'utf8')
const listView = readFileSync('src/runtime/document/views/ListView.vue', 'utf8')
const filterBuilder = readFileSync('src/runtime/document/views/FilterBuilder.vue', 'utf8')
const reportView = readFileSync('src/features/reports/ReportView.vue', 'utf8')
const zInput = readFileSync('../../packages/ui/src/components/ZInput.vue', 'utf8')
const zInputNumber = readFileSync('../../packages/ui/src/components/ZInputNumber.vue', 'utf8')
const zIcon = readFileSync('../../packages/ui/src/components/ZIcon.vue', 'utf8')
const zIconButtonSource = readFileSync('../../packages/ui/src/components/ZIconButton.vue', 'utf8')
const zSelect = readFileSync('../../packages/ui/src/components/ZSelect.vue', 'utf8')
const zCheckbox = readFileSync('../../packages/ui/src/components/ZCheckbox.vue', 'utf8')
const zRadio = readFileSync('../../packages/ui/src/components/ZRadio.vue', 'utf8')
const zButton = readFileSync('../../packages/ui/src/components/ZButton.vue', 'utf8')
const zIconButton = readFileSync('../../packages/ui/src/components/ZIconButton.vue', 'utf8')
const zPopover = readFileSync('../../packages/ui/src/components/ZPopover.vue', 'utf8')
const zDropdownMenu = readFileSync('../../packages/ui/src/components/ZDropdownMenu.vue', 'utf8')
const zDropdownMenuItem = readFileSync('../../packages/ui/src/components/ZDropdownMenuItem.vue', 'utf8')
const zDataGrid = readFileSync('../../packages/ui/src/components/ZDataGrid.vue', 'utf8')
const zDatePicker = readFileSync('../../packages/ui/src/components/ZDatePicker.vue', 'utf8')
const zDialog = readFileSync('../../packages/ui/src/components/ZDialog.vue', 'utf8')
const zToast = readFileSync('../../packages/ui/src/components/ZToast.vue', 'utf8')
const zPagination = readFileSync('../../packages/ui/src/components/ZPagination.vue', 'utf8')
const zLinkSelect = readFileSync('../../packages/ui/src/components/ZLinkSelect.vue', 'utf8')
const standardContentPages = [
  ['MetadataDesigner', readFileSync('src/features/metadata/MetadataDesigner.vue', 'utf8')],
  ['PlatformAudit', readFileSync('src/features/platform/PlatformAudit.vue', 'utf8')],
  ['PlatformOperations', readFileSync('src/features/platform/PlatformOperations.vue', 'utf8')],
  ['PlatformAdmin', readFileSync('src/features/platform/PlatformAdmin.vue', 'utf8')],
  ['TenantManagement', readFileSync('src/features/platform/TenantManagement.vue', 'utf8')],
  ['TenantOrganization', readFileSync('src/features/tenant/TenantOrganization.vue', 'utf8')],
] as const
const tokenNames = [...theme.matchAll(/--([a-z0-9-]+)\s*:/g)].map(([, name]) => name)
const baseTheme = theme.split('@media (pointer: coarse)')[0] ?? theme
const touchTheme = theme.split('@media (pointer: coarse)')[1] ?? ''
const tokens = Object.fromEntries(
  [...baseTheme.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
)
const touchTokens = Object.fromEntries(
  [...touchTheme.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
)

function luminance(hex: string): number {
  const channels = hex.replace('#', '').match(/.{2}/g)?.map(channel => Number.parseInt(channel, 16) / 255) ?? []
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

function contrastRatio(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

describe('ZTX Design Tokens', () => {
  // 场景：每个 Design Token 只能有一个权威定义，避免后续声明静默覆盖前面的值。
  it('每个自定义属性只声明一次', () => {
    // Given 主题文件中的全部自定义属性声明。
    // When 统计唯一 Token 名称。
    // Then 只允许触屏控件尺寸在 coarse pointer 媒体查询中进行响应式覆写。
    const duplicates = [...new Set(tokenNames.filter((name, index) => tokenNames.indexOf(name) !== index))]
    expect(duplicates).toEqual([
      'ztx-control-height-sm',
      'ztx-control-height',
      'ztx-control-height-lg',
      'ztx-icon-button-size',
    ])
  })
  // 场景：设计 Token 的文字颜色用于实际背景时，应满足 WCAG 2.2 AA 对比度。
  it('普通文字组合达到 4.5:1，对状态图标达到 3:1', () => {
    // Given 全局主题中定义的前景色和背景色组合。
    const textPairs: Array<[string, string]> = [
      ['ztx-text', 'ztx-page'],
      ['ztx-text-secondary', 'ztx-page'],
      ['ztx-text-accent-muted', 'ztx-surface'],
      ['ztx-warning', 'ztx-surface'],
      ['ztx-muted', 'ztx-page'],
      ['ztx-primary', 'ztx-on-primary'],
      ['ztx-on-danger', 'ztx-danger'],
      ['ztx-success-text', 'ztx-success-soft'],
      ['ztx-warning-text', 'ztx-warning-soft'],
      ['ztx-danger-text', 'ztx-danger-soft'],
      ['ztx-status-muted', 'ztx-surface'],
      ['ztx-number-muted', 'ztx-surface'],
      ['ztx-number-accent', 'ztx-surface'],
      ['ztx-chart-series-1', 'ztx-surface'],
      ['ztx-chart-series-2', 'ztx-surface'],
    ]
    const iconPairs: Array<[string, string]> = [['ztx-icon-muted', 'ztx-surface']]

    // When 按 WCAG 相对亮度公式计算对比度。
    const textResults = textPairs.map(([foreground, background]) => ({
      foreground,
      background,
      ratio: contrastRatio(tokens[foreground], tokens[background]),
    }))
    const iconResults = iconPairs.map(([foreground, background]) => ({
      foreground,
      background,
      ratio: contrastRatio(tokens[foreground], tokens[background]),
    }))

    // Then 普通文字至少 4.5:1，非文本图形至少 3:1。
    for (const result of textResults) {
      expect(result.ratio, result.foreground + ' on ' + result.background).toBeGreaterThanOrEqual(4.5)
    }
    for (const result of iconResults) {
      expect(result.ratio, result.foreground + ' on ' + result.background).toBeGreaterThanOrEqual(3)
    }
  })

  // 场景：业务枚举与日期字段必须使用 ZTX 主题控件，禁止退回浏览器原生展开面板。
  it('业务枚举和日期字段统一使用 ZTX 主题组件', () => {
    // Given 表单、明细表、列表快速筛选及高级筛选中的字段实现。
    // When 检查消费者与全局样式。
    // Then 不再依赖原生 select / input[type=date] 的 UA 面板。
    expect(formView).toContain('<ZSelect')
    expect(formView).toContain('<ZDatePicker')
    expect(formView).not.toContain('<select')
    expect(listView).toContain('<ZDatePicker')
    expect(filterBuilder).toContain('<ZDatePicker')
    expect(formView).not.toContain('type="date"')
    expect(listView).not.toContain('type="date"')
    expect(filterBuilder).not.toContain("return 'date'")
    expect(appStyles).not.toContain('.ztx-native-select')
  })

  // 场景：原生表单装饰、文本选中和滚动条样式必须由 ZTX 主题管理。
  it('主题化复选框、单选框、数字步进、文本选中和滚动条', () => {
    // Given 全局样式与主题 Token。
    // When 检查主题化规则及禁用状态语义。
    // Then 所有规则有明确的 Token 来源。
    expect(appStyles).toContain('.ztx-checkbox-input')
    expect(appStyles).toContain('.ztx-radio-input')
    expect(appStyles).toContain('::-webkit-inner-spin-button')
    expect(appStyles).toContain('*::selection')
    expect(appStyles).toContain('scrollbar-color')
    expect(theme).toContain('--ztx-disabled-opacity:')
    expect(theme).toContain('--ztx-scrollbar-thumb:')
    expect(theme).toContain('--ztx-selection-background:')
  })


  // 场景：禁用状态由统一的背景、边框、文字和图标 Token 表达，不通过整体透明度削弱控件。
  it('统一禁用控件 Token 且不对控件整体应用透明度', () => {
    // Given ZInput、ZSelect、ZCheckbox、ZRadio 和主题定义。
    // When 检查各控件禁用样式与 Token。
    // Then 所有可见禁用控件使用相同语义来源，整体 opacity 固定为 1。
    expect(tokens['ztx-disabled-bg']).toBe('#f0ebe3')
    expect(tokens['ztx-disabled-border']).toBe('#e5ddd3')
    expect(tokens['ztx-disabled-text']).toBe('#71685f')
    expect(tokens['ztx-disabled-icon']).toBe('#71685f')
    expect(tokens['ztx-disabled-opacity']).toBe('1')
    expect(tokens['ztx-disabled-text']).toBeTruthy()
    expect(zInput).toContain('disabled:bg-ztx-disabled-bg')
    expect(zInput).toContain('disabled:border-ztx-disabled-border')
    expect(zInput).toContain('disabled:opacity-100')
    expect(zSelect).toContain('disabled:bg-ztx-disabled-bg')
    expect(zSelect).toContain('group-disabled:text-ztx-disabled-icon')
    expect(zSelect).toContain('data-[disabled]:text-ztx-disabled-text')
    expect(zCheckbox).toContain('text-ztx-disabled-text')
    expect(zRadio).toContain('text-ztx-disabled-text')
    expect(appStyles).toContain('background: var(--ztx-disabled-bg)')
    expect(appStyles).toContain('border-color: var(--ztx-disabled-border)')
    expect(appStyles).toContain('opacity: 1')
    expect(zInput).not.toContain('disabled:opacity-[var(--ztx-disabled-opacity)]')
    expect(zSelect).not.toContain('disabled:opacity-[var(--ztx-disabled-opacity)]')
    expect(appStyles).not.toContain('opacity: var(--ztx-disabled-opacity)')
  })

  // 场景：触屏指针下常用控件热区提高到 40px，大型控件提高到 44px。
  it('为触屏指针定义独立的响应式控件尺寸', () => {
    // Given 主题中的 coarse pointer 响应式覆盖。
    // When 读取触屏专用 Token。
    // Then 触屏热区符合 40 / 44px 体验目标，桌面基础 Token 保持紧凑。
    expect(tokens['ztx-control-height-sm']).toBe('28px')
    expect(tokens['ztx-control-height']).toBe('32px')
    expect(tokens['ztx-control-height-lg']).toBe('36px')
    expect(tokens['ztx-icon-button-size']).toBe('30px')
    expect(touchTokens['ztx-control-height-sm']).toBe('40px')
    expect(touchTokens['ztx-control-height']).toBe('40px')
    expect(touchTokens['ztx-control-height-lg']).toBe('44px')
    expect(touchTokens['ztx-icon-button-size']).toBe('40px')
  })

  // 场景：常用字号层级应由语义 Token 统一定义。
  it('建立 22 / 16 / 13 / 12px 常用字号层级', () => {
    // Given 页面标题、区块标题、正文和辅助文字 Token。
    // When 读取主题变量。
    // Then 常用层级固定为 22 / 16 / 13 / 12px。
    expect(tokens['ztx-font-size-page-title']).toBe('22px')
    expect(tokens['ztx-font-size-kpi']).toBe('20px')
    expect(tokens['ztx-font-size-section-title']).toBe('16px')
    expect(tokens['ztx-font-size-body']).toBe('13px')
    expect(tokens['ztx-font-size-caption']).toBe('12px')
    expect(tokens['ztx-line-height-page-title']).toBe('1.3')
    expect(tokens['ztx-line-height-section-title']).toBe('1.35')
    expect(tokens['ztx-line-height-body']).toBe('1.5')
    expect(tokens['ztx-line-height-caption']).toBe('1.4')
    expect(tokens['ztx-font-weight-regular']).toBe('400')
    expect(tokens['ztx-font-weight-medium']).toBe('500')
    expect(tokens['ztx-font-weight-semibold']).toBe('600')
    expect(tokens['ztx-font-weight-bold']).toBe('700')
    expect(tokens['ztx-font-weight-extrabold']).toBe('800')
    expect(tokens['ztx-letter-spacing-normal']).toBe('0')
    expect(tokens['ztx-letter-spacing-wide']).toBe('0.02em')
    expect(tokens['ztx-letter-spacing-brand']).toBe('0.1em')
    expect(tokens['ztx-font-family-sans']).toContain('PingFang SC')
    expect(tokens['ztx-font-family-sans']).toContain('Segoe UI')
    expect(tokens['ztx-brand-mark-sm-size']).toBe('26px')
    expect(tokens['ztx-brand-mark-lg-size']).toBe('38px')
    expect(tokens['ztx-content-max-width']).toBe('1180px')
    expect(tokens['ztx-content-wide-max-width']).toBe('1440px')
    expect(tokens['ztx-auth-panel-max-width']).toBe('440px')
    expect(tokens['ztx-font-family-mono']).toContain('monospace')
    expect(tokens['ztx-font-size-micro']).toBeUndefined()
    expect(tokens['ztx-font-size-tiny']).toBeUndefined()
    expect(tokens['ztx-font-size-small']).toBeUndefined()
    expect(tokens['ztx-font-size-compact']).toBeUndefined()
  })

  // 场景：常用图标尺寸由少量 Token 档位管理，与图标按钮热区分离。
  it('统一图标尺寸档位与常用图标按钮尺寸', () => {
    // Given 图标档位和图标组件源码。
    // When 检查 Token 和组件映射。
    // Then 图标使用 12 / 14 / 16 / 18 / 20px 档位，旧的数字调用保持兼容。
    expect(tokens['ztx-icon-size-xs']).toBe('12px')
    expect(tokens['ztx-icon-size-sm']).toBe('14px')
    expect(tokens['ztx-icon-size-md']).toBe('16px')
    expect(tokens['ztx-icon-size-lg']).toBe('18px')
    expect(tokens['ztx-icon-size-xl']).toBe('20px')
    expect(zIcon).toContain('ZIconSize')
    expect(zIcon).toContain('number | ZIconSize')
    expect(zIcon).toContain('var(--ztx-icon-size-')
    expect(zIconButtonSource).toContain(':deep(svg)')
    expect(zIconButtonSource).toContain('var(--ztx-icon-size-md)')
  })

  // 场景：控件与表格高度必须由统一尺寸 Token 管理。
  it('统一控件和表格的实际高度 Token', () => {
    // Given 小、中、大控件及表头、紧凑行高。
    // When 读取主题尺寸。
    // Then 高度保持明确的紧凑尺寸档位。
    expect(tokens['ztx-control-height-sm']).toBe('28px')
    expect(tokens['ztx-control-height']).toBe('32px')
    expect(tokens['ztx-control-height-lg']).toBe('36px')
    expect(tokens['ztx-table-header-height']).toBe('36px')
    expect(tokens['ztx-table-row-compact-height']).toBe('32px')
  })

  // 场景：圆角、阴影和全局浮层层级应有统一且有序的 Token。
  it('统一圆角、阴影和全局浮层层级', () => {
    // Given 圆角、阴影和浮层层级 Token。
    const layers = [
      'ztx-layer-content',
      'ztx-layer-sticky',
      'ztx-layer-navigation',
      'ztx-layer-popover',
      'ztx-layer-dialog',
      'ztx-layer-toast',
    ].map(name => Number(tokens[name]))

    // When 读取主题定义。
    // Then 圆角与阴影均有统一来源，浮层层级严格递增。
    expect(tokens['ztx-radius-sm']).toBe('4px')
    expect(tokens['ztx-radius-md']).toBe('7px')
    expect(tokens['ztx-radius-lg']).toBe('10px')
    expect(tokens['ztx-radius-pill']).toBe('9999px')
    expect(tokens['ztx-shadow-card']).toContain('rgba')
    expect(tokens['ztx-shadow-popover']).toContain('rgba')
    expect(tokens['ztx-shadow-dialog']).toContain('rgba')
    expect(tokens['ztx-shadow-tooltip']).toContain('rgba')
    expect(layers).toEqual([0, 10, 30, 1000, 1100, 1200])
    expect(layers.every((value, index) => index === 0 || value > layers[index - 1])).toBe(true)
  })

  // 场景：标准管理页面与宽内容页面使用语义化宽度档位，不再各自散落裸像素宽度。
  it('页面内容宽度统一引用标准与宽内容 Token', () => {
    // Given 标准管理页面和宽屏信息页面的 Vue 源码。
    // When 检查容器宽度类名。
    // Then 标准页面使用 1180px Token，工作台 / 报表使用 1440px Token。
    for (const [page, source] of standardContentPages) {
      expect(source, page).toContain('max-w-ztx-content')
      expect(source, page).not.toMatch(/max-w-\[(?:1180|1280|1440)px\]/)
    }
    for (const [page, source] of [['WorkspaceHome', workspaceHome], ['ReportView', reportView]] as const) {
      expect(source, page).toContain('max-w-ztx-content-wide')
      expect(source, page).not.toMatch(/max-w-\[(?:1180|1280|1440)px\]/)
    }
    expect(tokens['ztx-content-max-width']).toBe('1180px')
    expect(tokens['ztx-content-wide-max-width']).toBe('1440px')
  })

  // 场景：工作台 SVG 坐标轴只能引用主题中真实定义的辅助文字颜色 Token。
  it('工作台 SVG 轴标签使用已定义的辅助文字色', () => {
    // Given 工作台中的 SVG 轴标签颜色声明。
    // When 检查引用的 CSS 自定义属性。
    // Then 轴标签应使用主题正式定义的 --ztx-muted。
    expect(workspaceHome).toContain('fill="var(--ztx-muted)"')
    expect(workspaceHome).not.toContain('--ztx-text-muted')
  })

  // 场景：常用间距档位必须遵循 4px 基础倍数。
  it('常用间距档位均为 4px 的整数倍', () => {
    // Given 统一的 4px 间距 Token。
    const names = ['ztx-space-1', 'ztx-space-2', 'ztx-space-3', 'ztx-space-4', 'ztx-space-5', 'ztx-space-6', 'ztx-space-8']
    // When 将 Token 值转换为像素。
    const values = names.map(name => Number.parseFloat(tokens[name]))
    // Then 所有间距值均为 4px 的整数倍。
    expect(values).toEqual([4, 8, 12, 16, 20, 24, 32])
    expect(values.every(value => value % 4 === 0)).toBe(true)
  })

  // 场景：所有基础控件的禁用状态使用统一 Token，禁止残留独立 opacity 灰化。
  it('全组件库禁用状态不再使用分散的 opacity 数值', () => {
    // Given 所有包含 disabled 状态的基础交互组件源码。
    const sources = [
      zButton, zIconButton, zPopover, zDropdownMenu, zDropdownMenuItem,
      zDataGrid, zDatePicker, zLinkSelect, zInput, zInputNumber, zSelect, zCheckbox, zRadio,
    ]
    // When 检查禁用态透明度与颜色 Token。
    // Then 禁用态透明度固定为 1，颜色由统一语义 Token 表达。
    for (const source of sources) {
      const opacityClasses: string[] = (source.match(/(?:disabled|data-\[disabled\]):opacity-[^ '"]+/g) ?? []) as string[]
      expect(opacityClasses.filter(className => !className.endsWith(':opacity-100'))).toEqual([])
    }
    expect(zButton).toContain('disabled:bg-ztx-disabled-bg')
    expect(zIconButton).toContain('disabled:text-ztx-disabled-icon')
    expect(zPopover).toContain('disabled:text-ztx-disabled-icon')
    expect(zDropdownMenu).toContain('disabled:text-ztx-disabled-icon')
    expect(zDropdownMenuItem).toContain('data-[disabled]:text-ztx-disabled-text')
    expect(zDatePicker).toContain('disabled:bg-ztx-disabled-bg')
    expect(zLinkSelect).toContain('disabled:bg-ztx-disabled-bg')
  })


  // 场景：常用交互控件统一使用同一个 Token 化键盘焦点环。
  it('所有常用交互控件共享单一键盘焦点环', () => {
    // Given 主题 Token 和 @ztx/ui 常用交互控件源码。
    const components: Array<[string, string]> = [
      ['ZButton', zButton],
      ['ZIconButton', zIconButton],
      ['ZInput', zInput],
      ['ZInputNumber', zInputNumber],
      ['ZSelect', zSelect],
      ['ZCheckbox', zCheckbox],
      ['ZRadio', zRadio],
      ['ZDatePicker', zDatePicker],
      ['ZPopover', zPopover],
      ['ZDropdownMenu', zDropdownMenu],
      ['ZDropdownMenuItem', zDropdownMenuItem],
      ['ZDialog', zDialog],
      ['ZToast', zToast],
      ['ZDataGrid', zDataGrid],
      ['ZPagination', zPagination],
    ]

    // When 检查共享焦点样式和每个组件消费者。
    // Then 所有组件使用 token 化焦点环，不再叠加独立 Tailwind Ring。
    expect(tokens['ztx-focus-ring']).toBe('var(--ztx-primary)')
    expect(appStyles).toContain('.ztx-focus-ring:focus-visible')
    expect(appStyles).toContain('outline: 2px solid var(--ztx-focus-ring)')
    expect(appStyles).toContain('.ztx-focus-ring[aria-invalid="true"]:focus-visible')
    // 所有输入类控件共用柔和焦点反馈，不在单个组件内复制焦点阴影。
    expect(appStyles).toContain('.ztx-control-focus:focus')
    expect(appStyles).toContain('box-shadow: 0 0 0 2px color-mix(in srgb, var(--ztx-primary) 15%, transparent)')
    expect(appStyles).toContain('color-mix(in srgb, var(--ztx-danger) 18%, transparent)')
    expect(zLinkSelect).not.toContain('ztx-focus-ring')
    expect(zLinkSelect).toContain('ztx-control-focus')
    expect(zLinkSelect).not.toContain('box-shadow:')
    const inputControls = new Set(['ZInput', 'ZInputNumber', 'ZSelect', 'ZLinkSelect', 'ZDatePicker'])
    for (const [name, source] of components) {
      const sharedFocusClass = inputControls.has(name) ? 'ztx-control-focus' : 'ztx-focus-ring'
      expect(source, name + ' 必须使用对应的共享焦点规范').toContain(sharedFocusClass)
      expect(source, name + ' 不得保留第二套 Tailwind 焦点 Ring').not.toContain('focus-visible:ring-2')
    }
  })

})
