/**
 * 数据中台路由（由采集管理分组装配）。
 *
 * 后端能力在采集宿主（spring-support-datalake-starter，/v2/datalake/**），
 * 仅当宿主 datalake.enabled=true 时可用；未启用时页面呈现「数据中台未启用」空态。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 只贡献叶子路由，保留原路径供收藏与深链访问。 */
export const datalakeRoutes: RouteConfigsTable[] = [
  {
    path: "/datalake/console",
    name: "DatalakeConsole",
    component: () => import("../views/DatalakeView.vue"),
    meta: {
      title: "数据中台",
      icon: "Coin",
      showLink: true,
      keepAlive: true,
      rank: 5,
      isVisible: "1",
    },
  },
];

export default datalakeRoutes;
