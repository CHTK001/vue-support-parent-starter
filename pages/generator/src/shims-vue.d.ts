/**
 * 本包的 .vue 模块声明。
 *
 * <p>类型检查时若 tsconfig 的 include 只覆盖本包源码，Vue SFC 的相对导入会因为
 * 缺少 `*.vue` 声明而报 TS2307；monitor 宿主的生产构建走 Vite（自带 .vue 解析），
 * 不受影响。这里只补声明，不改任何运行时行为。</p>
 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
