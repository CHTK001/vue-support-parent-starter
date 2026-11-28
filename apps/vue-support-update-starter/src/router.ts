/**
 * UpdateProvider 业务路由树（RouteConfigsTable[]）
 *
 * 共享 koi 壳（mode=router）装配约定：
 *   - 一级为「分组父节点」：仅用于侧边栏分组标题（无 component、无 redirect），
 *     由壳的 buildMenuFromRoutes 渲染为 el-sub-menu；
 *   - 二级为业务页面（懒加载 component），由壳的 registerRoutesUnderLayout
 *     平铺挂到 layout 下；
 *   - 不放 `/` redirect 与 catch-all（homePath 由 app.yaml 的 routeConfig 提供）。
 */
import type { RouteConfigsTable } from "@repo/core";

export const updateRoutes: RouteConfigsTable[] = [
  // ==================== 软件中心 ====================
  // 清单里的软件、外部检索下载、本机已安装枚举，是同一条「软件从哪来、装到哪」的链路。
  {
    path: "/grp-software",
    name: "GroupSoftware",
    meta: { title: "软件中心", icon: "Box", showLink: true, rank: 1 },
    children: [
      {
        path: "/software",
        name: "SoftwareList",
        component: () => import("./views/SoftwareList.vue"),
        meta: { title: "软件目录", icon: "Box", showLink: true, rank: 1 },
      },
      {
        path: "/installed",
        name: "Installed",
        component: () => import("./views/Installed.vue"),
        meta: { title: "已安装软件", icon: "Monitor", showLink: true, rank: 3 },
      },
    ],
  },

  // ==================== 动态库 ====================
  // 独立分组：本机快速检索、在线下载、部署到操作系统、缺失修复与卸载管理。
  {
    path: "/grp-library",
    name: "GroupLibrary",
    meta: { title: "动态库", icon: "Coin", showLink: true, rank: 2 },
    children: [
      {
        path: "/library",
        name: "LibraryList",
        component: () => import("./views/LibraryList.vue"),
        meta: { title: "下载与修复", icon: "Download", showLink: true, rank: 1 },
      },
    ],
  },

  // ==================== 系统运维 ====================
  // 提供商（下载源）、任务列表、系统设置，都是控制台自身的运维配置。
  // 定时自动检查属于「参数」而非「任务」，已随系统设置统一收口。
  {
    path: "/grp-ops",
    name: "GroupOps",
    meta: { title: "系统运维", icon: "Setting", showLink: true, rank: 3 },
    children: [
      {
        path: "/providers",
        name: "Providers",
        component: () => import("./views/Providers.vue"),
        meta: { title: "提供商配置", icon: "Connection", showLink: true, rank: 1 },
      },
      {
        path: "/providers/add",
        name: "ProviderAdd",
        component: () => import("./views/ProviderAdd.vue"),
        meta: { title: "新增提供商", icon: "Plus", showLink: false, rank: 0 },
      },
      {
        path: "/jobs",
        name: "Jobs",
        component: () => import("./views/Jobs.vue"),
        meta: { title: "任务", icon: "Timer", showLink: true, rank: 2 },
      },
      {
        path: "/settings",
        name: "Settings",
        component: () => import("./views/Settings.vue"),
        meta: { title: "系统设置", icon: "Setting", showLink: true, rank: 3 },
      },
    ],
  },
];

export default updateRoutes;
