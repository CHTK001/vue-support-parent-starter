/**
 * 软件资源维护路由（@pages/software）。
 *
 * <p>一个菜单分组 + 5 个叶子页：软件管理 / 提供商管理 / 配置管理 / 软件任务 / 动态库管理。
 * 目录配置并入「配置管理」，版本清单并入「软件管理」的软件详情，
 * 不再单独占菜单（用户 2026-12-10 定版）。视图与 API 同源，宿主只需把本数组
 * 展开进路由表；后端出口由 monitor 宿主装配（`spring-api-support-common-software-starter`，
 * 前缀 `/ms/software/**`）。</p>
 */
import type { RouteConfigsTable } from "@repo/core";

/** 软件资源菜单分组 */
export const softwareRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-software",
    name: "GroupSoftware",
    meta: { title: "软件资源", icon: "Files", showLink: true, rank: 14 },
    children: [
      {
        path: "/software/catalog",
        name: "SoftwareCatalog",
        component: () => import("../views/SoftwareCatalogView.vue"),
        meta: { title: "软件管理", icon: "List", showLink: true, keepAlive: true, rank: 1, isVisible: "1" },
      },
      {
        path: "/software/providers",
        name: "SoftwareProviders",
        component: () => import("../views/SoftwareProvidersView.vue"),
        meta: { title: "提供商管理", icon: "SetUp", showLink: true, keepAlive: true, rank: 2, isVisible: "1" },
      },
      {
        path: "/software/settings",
        name: "SoftwareSettings",
        component: () => import("../views/SoftwareSettingsView.vue"),
        meta: { title: "配置管理", icon: "Setting", showLink: true, keepAlive: true, rank: 3, isVisible: "1" },
      },
      {
        path: "/software/jobs",
        name: "SoftwareJobs",
        component: () => import("../views/SoftwareJobsView.vue"),
        meta: { title: "软件任务", icon: "Odometer", showLink: true, keepAlive: true, rank: 4, isVisible: "1" },
      },
      {
        path: "/software/libraries",
        name: "SoftwareLibraries",
        component: () => import("../views/SoftwareLibrariesView.vue"),
        meta: { title: "动态库管理", icon: "Box", showLink: true, keepAlive: true, rank: 5, isVisible: "1" },
      },
    ],
  },
];

export default softwareRoutes;
