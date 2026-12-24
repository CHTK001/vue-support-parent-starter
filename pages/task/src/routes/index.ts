/**
 * 任务模块路由配置（@pages/task）
 *
 * 承载异步任务监控（/v2/asynctask）与 Lazy 聚合任务中心（/v2/task/lazy）。
 * 任务派发页（/task/dispatch）已于 2026-12-18 随后端人机管理面一并退役，
 * 后端仅保留 submit / status / cancel / result 四个机器端点，不再有页面入口。
 * 调度中心与调度控制台已迁至 @pages/job（路由 /job/console）。
 *
 * 嵌套结构：task 父节点 + 异步任务 / Lazy 聚合两个叶子子路由；父节点无 component（仅 redirect），
 * 叶子节点挂到 koi layout 下。
 */
import type { RouteConfigsTable } from "@repo/core";
import type { StaticMenuItem } from "@repo/pinia";

export const taskRoutes: RouteConfigsTable[] = [
  {
    path: "/task",
    name: "Task",
    redirect: "/task/async",
    meta: {
      title: "任务中心",
      icon: "Position",
      showLink: true,
    },
    children: [
      {
        path: "/task/async",
        name: "TaskAsync",
        component: () => import("../views/AsyncTaskMonitor.vue"),
        meta: {
          title: "异步任务",
          icon: "DataLine",
          showLink: true,
          keepAlive: true,
        },
      },
      {
        path: "/task/lazy",
        name: "TaskLazy",
        component: () => import("../views/LazyTaskMonitor.vue"),
        meta: {
          title: "Lazy 聚合",
          icon: "SetUp",
          showLink: true,
          keepAlive: true,
        },
      },
    ],
  },
];

/**
 * 静态菜单（用于 registerStaticMenu，驱动侧边栏）
 */
export const taskMenus: StaticMenuItem[] = [
  {
    path: "/task",
    name: "Task",
    redirect: "/task/async",
    meta: { title: "任务中心", icon: "Position", isVisible: "1" },
    children: [
      {
        path: "/task/async",
        name: "TaskAsync",
        meta: { title: "异步任务", icon: "DataLine", isVisible: "1" },
      },
      {
        path: "/task/lazy",
        name: "TaskLazy",
        meta: { title: "Lazy 聚合", icon: "SetUp", isVisible: "1" },
      },
    ],
  },
];
