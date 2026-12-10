/**
 * 组件文档页的「草稿」解析与本地格式化工具。
 *
 * <p>文档页把用户编辑的参数值、插槽草稿序列化成可复制的 Vue 单文件组件（{@code exampleCode}），
 * 同时也要把插槽草稿反解成可渲染的 {@code DemoNode} 树（实时预览）。两种用法共用本文件：</p>
 *
 * <ul>
 *   <li>{@link kitComponentNames}：由 ReKit 插件注册的组合件名（ReFormItem / ReRadioGroup 等）。
 *       它们没有独立安装入口，代码草稿里必须按「解构导入」而非「默认导入」写出，
 *       入口路径走 {@code @repo/ui/re-kit}。</li>
 *   <li>{@link parseSlotDraft}：把插槽草稿解析成节点树。草稿有两种形态——纯文本（按文本渲染）
 *       与 JSON 数组（按 {@code DemoNode} 渲染），解析失败时返回可读错误而不是抛异常。</li>
 *   <li>{@link scopedText}：把草稿文本里的 {@code {{ path }}} 占位替换成插槽作用域里的真实值。</li>
 *   <li>{@link localDateTime} / {@link localDateInput}：日期值在文档草稿里的本地化写法，
 *       与 {@code ReDatePicker} 的字符串契约一致（避免 UTC 偏移把示例日期写成前一天）。</li>
 * </ul>
 */
import { ReAlert, ReAvatar, ReCol, ReDescriptions, ReDescriptionsItem, ReDivider, ReDropdown, ReDropdownItem, ReDropdownMenu, ReFormItem, ReLink, ReOption, ReRadio, ReRadioButton, ReRadioGroup, ReRow, ReTableColumn, ReTreeSelect } from '@repo/ui/re-kit'
import type { DemoNode } from '../../demos'

/** ReKit 组合件名（与 packages/ui/src/components/ReKit/index.ts 的导出逐字一致）。 */
export const kitComponentNames: ReadonlySet<string> = new Set<string>([
  'ReOption',
  'ReFormItem',
  'ReRow',
  'ReCol',
  'ReRadioGroup',
  'ReRadio',
  'ReRadioButton',
  'ReTreeSelect',
  'ReTableColumn',
  'ReDropdown',
  'ReDropdownMenu',
  'ReDropdownItem',
  'ReDescriptions',
  'ReDescriptionsItem',
  'ReAlert',
  'ReDivider',
  'ReLink',
  'ReAvatar',
])

/** ReKit 组合件实例表：插槽子节点按名取组件时不必依赖全局注册。 */
export const kitComponents: Readonly<Record<string, unknown>> = {
  ReOption,
  ReFormItem,
  ReRow,
  ReCol,
  ReRadioGroup,
  ReRadio,
  ReRadioButton,
  ReTreeSelect,
  ReTableColumn,
  ReDropdown,
  ReDropdownMenu,
  ReDropdownItem,
  ReDescriptions,
  ReDescriptionsItem,
  ReAlert,
  ReDivider,
  ReLink,
  ReAvatar,
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** {@code YYYY-MM-DDTHH:mm:ss}：代码草稿里 `new Date(...)` 的稳定写法（本地时区）。 */
export function localDateTime(value: Date): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

/**
 * 日期控件输入值：只保留 {@code YYYY-MM-DD}。
 *
 * <p>入参可能是 Date、时间戳、ISO 串或空值；无法解析时回空串，让控件显示占位而不是 Invalid Date。</p>
 */
export function localDateInput(value: unknown): string {
  if (value == null || value === '') return ''
  const date = value instanceof Date ? value : new Date(value as string | number)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * 解析插槽草稿。
 *
 * <p>空草稿 → `{ children: [] }`（不渲染子节点，也不报错）；以 `[` / `{` 开头的草稿按 JSON 解析，
 * 但只接受「DemoNode 对象或对象数组」，否则给出错误提示交由页面展示；其余按纯文本处理。</p>
 */
export function parseSlotDraft(draft: string): { children?: DemoNode[]; error?: string } {
  const text = (draft || '').trim()
  if (!text) return { children: [] }
  if (!text.startsWith('[') && !text.startsWith('{')) return { children: [] }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { error: `插槽草稿不是合法 JSON：${error instanceof Error ? error.message : String(error)}` }
  }
  const list = Array.isArray(parsed) ? parsed : [parsed]
  const invalid = list.find((entry) => entry == null || typeof entry !== 'object' || typeof (entry as { name?: unknown }).name !== 'string')
  if (invalid !== undefined) return { error: '插槽草稿每项必须是带 name 的对象（如 {"name":"ReInput"}）' }
  return { children: list as DemoNode[] }
}

/**
 * 把草稿文本里的 {@code {{ path }}} 替换为插槽作用域里的值。
 *
 * <p>对象值序列化成 JSON，`null` / `undefined` 渲染成空串——避免把 "undefined" 印到页面上。</p>
 */
export function scopedText(text: string, scope: Record<string, unknown> = {}): string {
  if (!text) return ''
  return text.replace(/{{\s*([\w.]+)\s*}}/g, (_match, path: string) => {
    const value = path.split('.').reduce<unknown>((current, key) => {
      if (current !== null && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, key)) {
        return (current as Record<string, unknown>)[key]
      }
      return undefined
    }, scope)
    if (value == null) return ''
    return typeof value === 'object' ? JSON.stringify(value) : String(value)
  })
}
