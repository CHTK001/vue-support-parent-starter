/**
 * 数据湖控制台路由。
 *
 * 后端能力在独立部署壳（spring-api-support-datalake-starter，/v2/datalake/**）或
 * 采集宿主（spring-support-datalake-starter）；仅当宿主 datalake.enabled=true 时可用，
 * 未启用时页面呈现「数据中台未启用」空态。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 数据湖控制台：处理段编排、投递目标、被动采集器与订阅管理。 */
export const datalakeRoutes: RouteConfigsTable[] = [
  {
    path: "/datalake/console",
    name: "DatalakeConsole",
    component: () => import("../views/DatalakeView.vue"),
    meta: {
      title: "数据湖",
      icon: "Coin",
      showLink: true,
      keepAlive: true,
      rank: 6,
      isVisible: "0",
    },
  },
];

export default datalakeRoutes;
