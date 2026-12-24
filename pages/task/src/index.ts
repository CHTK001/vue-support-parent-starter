/**
 * @pages/task — 任务中心共享层
 *
 * 承载异步任务监控（/v2/asynctask）与 Lazy 聚合任务（/v2/task/lazy）页面和 API。
 * 任务派发页（/task/dispatch）与 /v2/taskdistribution 的人机管理端点已于 2026-12-18 退役，
 * 后端只保留 submit / status / cancel / result 四个机器端点（远端工作节点协议），前端不再调用。
 * 调度中心与调度控制台已迁至 @pages/job。
 */
import { registerMenuViewModules } from "@repo/core";
import "@repo/theme/styles/scheduler.css";

// 后端菜单 component → 本地页面（懒加载，仅访问时 import）
registerMenuViewModules({
  "views/task/async/index.vue": () => import("./views/AsyncTaskMonitor.vue"),
  "views/task/lazy/index.vue": () => import("./views/LazyTaskMonitor.vue"),
});

export { taskRoutes, taskMenus } from "./routes";
export * from "./api/types";
export * from "./api/asyncTaskApi";
export * from "./api/lazyTaskApi";
