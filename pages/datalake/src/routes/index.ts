/**
 * 数据中台路由（独立分组）。
 *
 * 后端能力在 monitor 进程内（spring-support-datalake-starter，/v2/datalake/**），
 * 仅当宿主 datalake.enabled=true 时可用；未启用时页面呈现「数据中台未启用」空态。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 数据中台路由树 */
export const datalakeRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-datalake",
    name: "GroupDatalake",
    meta: { title: "数据中台", icon: "DataAnalysis", showLink: true, rank: 4 },
    children: [
      {
        path: "/datalake/console",
        name: "DatalakeConsole",
        component: () => import("../views/DatalakeView.vue"),
        meta: {
          title: "数据中台",
          icon: "Coin",
          showLink: true,
          keepAlive: true,
          rank: 1,
          isVisible: "1",
        },
      },
    ],
  },
];

export default datalakeRoutes;
