/**
 * vue-support-template-starter Vite 配置
 *
 * UI 组件模板应用：全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，
 * 纯前端展示（无后端依赖），不配置业务代理。
 *
 * 端口仅为应用默认配置；本机启动须遵守工作区当前服务策略。
 */
import { createVite } from "../../turbo/vite/createVite.ts";
import { componentDocsPlugin } from './docs.plugin';

const config = createVite({
  appName: "vue-support-template-starter",
  title: "Vue 组件文档",
  plugins: [componentDocsPlugin()],
  alias: {
    "@": "apps/vue-support-template-starter/src",
    // 可视化大屏（@pages/bigscreen，实目录 pages/screen）：七屏展厅 + 自定义大屏，
    // 视图 / API / 路由同源在页面包内，宿主只挂路由（与 monitor 壳同款接法：
    // alias 指向页面根，业务侧统一写 @pages/bigscreen/src/... 深路径）。
    "@pages/bigscreen": "pages/screen",
    "@pages/datasource": "pages/datasource",
    // 三个组件能力验收台（表格 / 远程组件 / 关系图）的真实实现位于 monitor 页面包，
    // 文档站只挂路由、复用同一份源码（R4：同一能力不写第二份实现）。
    "@pages/monitor": "pages/monitor",
    // SSH 密钥生成器（@pages/generator）：页面根，业务深导入写 @pages/generator/src/...（与 monitor 壳同口径）。
    "@pages/generator": "pages/generator",
  },
  server: {
    port: 8795,
    strictPort: true,
    host: "0.0.0.0",
  },
  config: {
    preview: {
      port: 8795,
      strictPort: true,
      host: "0.0.0.0",
    },
  },
});

// 文档会按需导入跨 packages 的组件；所有组件必须共用同一个 Vue 运行时。
config.resolve = { ...config.resolve, dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity'] };
// 工作区包包含配置、路由及主题注册表，必须沿源码图共享同一份实例。
// 将 core/utils 整包预构建会把这些注册表复制到优化产物，导致主题基础路由丢失。
config.optimizeDeps = {
  ...config.optimizeDeps,
  // 公共 HTML 在请求时生成，依赖扫描需显式从真实 Vue 入口开始。
  entries: ['src/main.ts'],
  exclude: [...(config.optimizeDeps?.exclude ?? []), '@repo/app', '@repo/core', '@repo/utils', '@repo/theme', '@repo/config', '@repo/pinia', '@repo/languages', '@repo/ui', 'maplibre-gl'],
  // cesium 整包进预构建：其深层 CJS 依赖（mersenne-twister/urijs 等）以默认导入被 engine 引用，
  // 排除预构建会直引裸 CJS 报无 default 导出（与隔离宿主同口径，已验 21/21）。
  include: [
    'vue', 'vue-router', 'element-plus', '@element-plus/icons-vue', 'cesium',
    '@repo/core > nprogress', '@repo/core > devtools-detector', '@repo/core > secure-render-text', '@repo/core > socket.io-client',
    '@repo/utils > dexie', '@repo/utils > mitt', '@repo/pinia > pinia-plugin-persistedstate', '@repo/theme > qrcode',
    '@repo/ui > cropperjs', '@repo/ui > @antv/g6', '@repo/ui > @antv/x6', '@repo/ui > @antv/x6-plugin-keyboard',
  ],
};
export default config;
