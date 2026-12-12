declare module 'virtual:re-component-docs' {
  import type { DocIndexEntry, DocMeta } from './views/docs/types'
  /** 目录索引（轻量：名称/来源/计数）。 */
  const index: DocIndexEntry[]
  export default index
  /** 同上具名导出，便于文档页按条目渲染。 */
  export const componentIndex: DocIndexEntry[]
  /** 组件实现（按需 import）。 */
  export const components: Record<string, () => Promise<{ default: import('vue').Component }>>
  /** 完整契约（按组件懒加载，只有选中组件才拉取自己的那一份）。 */
  export function loadMeta(name: string): Promise<DocMeta | undefined>
}

declare module 'virtual:re-component-meta:*' {
  import type { DocMeta } from './views/docs/types'
  const meta: DocMeta
  export default meta
}
