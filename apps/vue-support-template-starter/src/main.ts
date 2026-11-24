/**
 * vue-support-template-starter 入口 —— UI 组件全量模板 / 演示壳。
 *
 * <p>与 monitor 壳同款装配（mode: "router" + koi 主题默认安装），差异只有一点：
 * 组件不走 preset 子集，而是通过 {@link ./uiAll.ts} 的全量清单显式安装 ——
 * 目标是「全部 Re* 组件在一个应用里可见、可点、可比对」。</p>
 *
 * <p>纯前端展示应用：app.yaml 关闭鉴权（openAuth: false），不配置任何后端代理；
 * 业务组件（ReChat / ReRagManager 等）在无服务接入时由 Gallery 的错误边界
 * 展示占位说明，不影响其余组件浏览。</p>
 */
import { createContextApp } from "@repo/app";
import { UI_ALL_COMPONENTS } from "./uiAll";
import { templateRoutes } from "./router";
import "./styles/template.css";

await createContextApp({
  appName: "vue-support-template-starter",
  title: "UI 组件模板",
  mode: "router",
})
  .ui({ components: UI_ALL_COMPONENTS })
  .routes(templateRoutes)
  .mount("#app");
