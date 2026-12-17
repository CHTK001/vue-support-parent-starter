/**
 * @pages/policy —— 策略任务页面包（监控 → 策略）
 *
 * 一个页面 = 一个包：策略工作区（8 个分区）的视图、页内组件、组合式函数与数据访问都收在这里，
 * 宿主（monitor / system 壳）只 `...policyRoutes` 安装路由，不再把页面当作某个宿主视图目录下的子模块。
 *
 * 后端契约：`/v2/policy/**`（限流 / 黑白名单 / 热更新 / 消息头 / 灰度 / 接口管控 / 命中）
 * 与 `/v2/policy-center/**`（模块配置、快照、导入导出、审计、健康）。
 */
import { registerMenuViewModules } from "@repo/core";

// 远程菜单的 component 字段有两种历史口径：老库写 `views/system/monitor/policy/index.vue`
//（页面原先挂在 system 的 monitor 视图目录下），新库写 `views/policy/index.vue`。两个都登记，
// 指向同一个实现，避免升级时菜单死链。
registerMenuViewModules({
  "views/system/monitor/policy/index.vue": () => import("./views/PolicyTask.vue"),
  "views/policy/index.vue": () => import("./views/PolicyTask.vue"),
});

export { policyRoutes } from "./routes";
export * from "./api/policyApi";
export type * from "./api/policyTypes";
