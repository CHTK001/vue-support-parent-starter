import { createContextApp } from "@repo/app";
import { createRouter, createWebHashHistory } from "vue-router";
import type { App as VueApp } from "vue";
import * as ElementPlusIcons from "@element-plus/icons-vue";
import { ElConfigProvider, ElLoadingDirective } from "element-plus";
import DocsApp from "./DocsApp.vue";
import ReDocsPage from "./views/docs/ReDocsPage.vue";
import LoginDemoPage from "./views/demo/LoginDemoPage.vue";
import "@repo/theme/styles/tokens.css";
import "@repo/theme/koi/styles/index.scss";
import "element-plus/theme-chalk/dark/css-vars.css";
import "element-plus/es/components/message/style/css";
import "element-plus/es/components/message-box/style/css";
import "element-plus/es/components/notification/style/css";
import "element-plus/es/components/loading/style/css";
import "element-plus/es/components/container/style/css";
import "element-plus/es/components/button/style/css";
import "element-plus/es/components/card/style/css";
import "element-plus/es/components/dialog/style/css";
import "element-plus/es/components/empty/style/css";
import "element-plus/es/components/form/style/css";
import "element-plus/es/components/form-item/style/css";
import "element-plus/es/components/menu/style/css";
import "element-plus/es/components/pagination/style/css";
import "element-plus/es/components/popover/style/css";
import "element-plus/es/components/table/style/css";
import "element-plus/es/components/tooltip/style/css";
import "./styles/docs-standalone.css";

document.documentElement.classList.add("docs-standalone");

const docsRouter = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", name: "component-docs", component: ReDocsPage },
    { path: "/login-demo", name: "login-demo", component: LoginDemoPage },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

/** Keep the documentation app's minimal Element Plus integration independent of Koi's shell. */
async function installDocs(app: VueApp): Promise<void> {
  app.component("ElConfigProvider", ElConfigProvider);
  app.directive("loading", ElLoadingDirective);

  for (const [name, component] of Object.entries(ElementPlusIcons)) {
    app.component(name, component);
  }
}

await createContextApp({
  appName: "vue-support-template-starter",
  title: "Vue 组件文档",
  mode: "single",
  // This app owns its small docs-only router and Element Plus integration; skip
  // the Koi shell installer so shared business routes and layouts never render here.
  install: installDocs,
})
  .app(DocsApp)
  .use(docsRouter)
  // 文档页自己按需 import 组件（virtual:re-component-docs 的 components[name]()），
  // 只有示例插槽里会被 resolveComponent 解析的组合件/表单控件需要全局注册。
  // 全量注册会让 installUi 在挂载前预载 99 个组件入口（实测 310 个 JS 请求 / 7.4s）。
  .ui({ components: ["ReKit", "ReInput", "ReInputNumber"] })
  .mount("#app");
