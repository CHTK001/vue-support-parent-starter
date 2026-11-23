/**
 * @techui/scifi 是纯 JS 包（无 .d.ts），这里补最小模块声明：
 * 默认导出 TechUIInit(options) → Promise<void>（加载 wasm 核心 + app.use 注册全局组件/指令）。
 * 组件本身经 app.use 全局注册，模板里按全局名使用，无需逐个声明。
 */
declare module "@techui/scifi" {
  const TechUIInit: (options?: Record<string, unknown>) => Promise<void>;
  export default TechUIInit;
}
