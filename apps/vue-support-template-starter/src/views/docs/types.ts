export interface DocProp {
  name: string
  type: string
  default: string | null
  required: boolean
  description: string
  options: string[]
}
export interface DocMeta {
  name: string
  source: string
  note: string
  readme?: string
  props: DocProp[]
  events: { name: string; type: string; description: string }[]
  slots: string[]
}
