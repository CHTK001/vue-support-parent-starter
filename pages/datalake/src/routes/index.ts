/**
 * 数据湖投递配置兼容路由（采集管理的资源配置入口）。
 *
 * 后端能力在采集宿主（spring-support-datalake-starter，/v2/datalake/**），
 * 仅当宿主 datalake.enabled=true 时可用；未启用时页面呈现「数据中台未启用」空态。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 隐藏旧路径供收藏与深链访问；处理流程在采集器内维护。 */
export const datalakeRoutes: RouteConfigsTable[] = [
  {
    path: "/datalake/console",
    name: "DatalakeConsole",
    component: () => import("../views/DatalakeView.vue"),
    meta: {
      title: "投递与订阅配置",
      icon: "Coin",
      showLink: false,
      keepAlive: true,
      rank: 5,
      isVisible: "0",
    },
  },
];

export default datalakeRoutes;
