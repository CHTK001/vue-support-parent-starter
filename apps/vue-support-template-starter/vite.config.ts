/**
 * vue-support-template-starter Vite 配置
 *
 * UI 组件模板应用：全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，
 * 纯前端展示（无后端依赖），不配置业务代理。
 *
 * 端口 8795：避开既有 app（8848 / 15689 / 19092 / 19093 / 19096 / 8095 / 8096 / 8890 / 8790）。
 */
import { createVite } from "../../turbo/vite/createVite.ts";

export default createVite({
  appName: "vue-support-template-starter",
  title: "UI 组件模板",
  alias: {
    "@": "apps/vue-support-template-starter/src",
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
