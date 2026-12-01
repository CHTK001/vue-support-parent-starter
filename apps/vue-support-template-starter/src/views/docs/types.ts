export type DocOptionValue = string | number | boolean | null

/** 当前草稿值的实际来源，用于让控件显示、预览和代码生成保持一致。 */
export type DocDraftSource = 'example' | 'default' | 'unset'

export interface DocOption {
  value: DocOptionValue
  label: string
}

export interface DocProp {
  name: string
  type: string
  default: string | null
  required: boolean
  description: string
  options: DocOption[]
  /** 相对仓库的声明位置；继承成员保留原始来源。 */
  source?: string
}
export interface DocSlot {
  name: string
  type: string
  /** 模板中实际绑定到插槽的表达式；与 TypeScript 作用域类型分开。 */
  bindings: string[]
  description: string
  source?: string
}
export interface DocMethod {
  name: string
  type: string
  description: string
  source?: string
  kind: 'method' | 'state'
}
export interface DocStructure {
  name: string
  description: string
  source: string
  fields: DocProp[]
}
export interface DocMeta {
  name: string
  source: string
  note: string
  readme?: string
  props: DocProp[]
  events: { name: string; type: string; description: string }[]
  slots: string[]
  slotDetails: DocSlot[]
  methods: DocMethod[]
  structures: DocStructure[]
  /** 源码确认的属性 / 事件透传边界。 */
  passthrough: string[]
}
