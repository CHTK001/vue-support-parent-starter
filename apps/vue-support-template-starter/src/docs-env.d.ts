declare module 'virtual:re-component-docs' {
  const metadata: import('./views/docs/types').DocMeta[]
  export default metadata
  export const components: Record<string, () => Promise<{ default: import('vue').Component }>>
}
