/**
 * 业务路由
 *
 * 单页应用（mode=single），本地 Hash 路由：
 *   /software   -> 软件清单
 *   /search     -> 搜索 / 下载 / 版本
 *   /providers  -> 提供商配置
 *   /installed  -> 已安装软件
 *   /jobs       -> 任务 / 定时
 *   /settings   -> 系统设置
 */
import { createRouter, createWebHashHistory, type RouteRecordRaw } from "vue-router";

const routes: RouteRecordRaw[] = [
  {
    path: "/",
    redirect: "/software",
  },
  {
    path: "/software",
    name: "software",
    component: () => import("./views/SoftwareList.vue"),
    meta: { title: "软件清单" },
  },
  {
    path: "/search",
    name: "search",
    component: () => import("./views/SearchDownload.vue"),
    meta: { title: "搜索 / 下载 / 版本" },
  },
  {
    path: "/providers",
    name: "providers",
    component: () => import("./views/Providers.vue"),
    meta: { title: "提供商配置" },
  },
  {
    path: "/installed",
    name: "installed",
    component: () => import("./views/Installed.vue"),
    meta: { title: "已安装软件" },
  },
  {
    path: "/jobs",
    name: "jobs",
    component: () => import("./views/Jobs.vue"),
    meta: { title: "任务 / 定时" },
  },
  {
    path: "/settings",
    name: "settings",
    component: () => import("./views/Settings.vue"),
    meta: { title: "系统设置" },
  },
  {
    path: "/:pathMatch(.*)*",
    redirect: "/software",
  },
];

export default createRouter({
  history: createWebHashHistory(),
  routes,
});
