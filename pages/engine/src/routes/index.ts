/**
 * 能力门户路由（@pages/engine）
 *
 * 分组「监控管理」+ 叶子「能力门户」。视图、API、路由同源，宿主只展开一次。
 */
import type { RouteConfigsTable } from "@repo/core";
import type { StaticMenuItem } from "@repo/pinia";

export const engineRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-monitor",
    name: "GroupMonitor",
    meta: {
      title: "监控管理",
      icon: "Monitor",
      showLink: true,
      rank: 16,
    },
    children: [
      {
        path: "/engine/portal",
        name: "EnginePortal",
        component: () => import("../views/EnginePortalView.vue"),
        meta: {
          title: "能力门户",
          icon: "Cpu",
          showLink: true,
          keepAlive: true,
        },
      },
    ],
  },
];

/** 静态菜单（宿主走路由树推导时可不使用） */
export const engineMenus: StaticMenuItem[] = [
  {
    path: "/grp-monitor",
    name: "GroupMonitor",
    meta: { title: "监控管理", icon: "Monitor", isVisible: "1" },
    children: [
      {
        path: "/engine/portal",
        name: "EnginePortal",
        meta: { title: "能力门户", icon: "Cpu", isVisible: "1" },
      },
    ],
  },
];
