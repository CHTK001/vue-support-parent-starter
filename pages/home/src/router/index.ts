/**
 * AI 图像生成工作台路由树（router 模式，hash 路由由框架默认提供）。
 *
 * <p>单页单路由：工作台即主页（app.yaml homePath=/home），菜单由
 * createContextApp 的 buildMenuFromRoutes 从本表自动推导。兜底路由把未知
 * hash 重定向回 /home，避免直达陌生地址白屏。</p>
 */
import type { RouteConfigsTable } from "@repo/core";
import HomeView from "../views/HomeView.vue";

export const homeRoutes: RouteConfigsTable[] = [
  {
    path: "/home",
    name: "HomeWorkspace",
    component: HomeView,
    meta: { title: "图像工作台", icon: "Picture", showLink: true, rank: 1 },
  },
  {
    path: "/:pathMatch(.*)*",
    name: "HomeFallback",
    redirect: "/home",
    meta: { showLink: false },
  },
];

export default homeRoutes;
