/**
 * 策略页面路由（@pages/policy）
 *
 * 一个页面就是一个工作区：左侧 8 个分区（总览 / 热更新 / 限流 / 访问名单 / 灰度 /
 * 消息头 / 接口管控 / 策略中心）由页面自身的 `PolicyTask.vue` 切换，不再拆成多条路由。
 *
 * 宿主（monitor / system 壳）直接 `...policyRoutes` 安装本页，页面实现只存在于本包。
 */
import type { RouteConfigsTable } from "@repo/core";

export const policyRoutes: RouteConfigsTable[] = [
  {
    path: "/monitor/policy",
    name: "MonitorPolicy",
    component: () => import("../views/PolicyTask.vue"),
    meta: {
      title: "策略控制台",
      icon: "Setting",
      showLink: true,
      keepAlive: true,
    },
  },
];
