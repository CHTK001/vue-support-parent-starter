/**
 * vue-support-template-starter Vite 配置
 *
 * UI 组件模板应用：全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，
 * 纯前端展示（无后端依赖），不配置业务代理。
 *
 * 端口 8795：避开既有 app（8848 / 15689 / 19092 / 19093 / 19096 / 8095 / 8096 / 8890 / 8790）。
 */
import { createVite } from "../../turbo/vite/createVite.ts";
import { componentDocsPlugin } from './docs.plugin';

const config = createVite({
  appName: "vue-support-template-starter",
  title: "UI 组件模板",
  plugins: [componentDocsPlugin()],
  alias: {
    "@": "apps/vue-support-template-starter/src",
    // 可视化大屏（@pages/bigscreen，实目录 pages/screen）：七屏展厅 + 自定义大屏，
    // 视图 / API / 路由同源在页面包内，宿主只挂路由（与 monitor 壳同款接法：
    // alias 指向页面根，业务侧统一写 @pages/bigscreen/src/... 深路径）。
    "@pages/bigscreen": "pages/screen",
  },
  server: {
    port: 8795,
    strictPort: true,
    host: "0.0.0.0",
  },
  preview: {
    port: 8795,
    strictPort: true,
    host: "0.0.0.0",
  },
});

// 文档会按需导入跨 packages 的组件；所有组件必须共用同一个 Vue 运行时。
config.resolve = { ...config.resolve, dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity'] };
config.optimizeDeps = { ...config.optimizeDeps, include: ['vue', 'vue-router', 'element-plus', '@element-plus/icons-vue', '@repo/core', '@repo/utils', '@repo/ui > cropperjs', '@repo/ui > viewerjs', '@repo/ui > @antv/g6', '@repo/ui > @antv/x6', '@repo/ui > @antv/x6-plugin-keyboard'] };
export default config;
