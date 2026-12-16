/**
 * 低代码页面搭建路由。
 *
 * 列表页进侧边栏；设计器与预览是跳板页（`showLink:false`），
 * 只由列表的操作按钮进入，不进菜单。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 低代码页面集合 */
export const lowcodeRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-lowcode",
    name: "GroupLowcode",
    meta: { title: "低代码", icon: "Grid", showLink: true, rank: 10 },
    children: [
      {
        path: "/lowcode/pages",
        name: "LowcodePages",
        component: () => import("../views/PageListView.vue"),
        meta: { title: "页面搭建", icon: "Grid", showLink: true, rank: 1 },
      },
      {
        path: "/lowcode/designer/:id",
        name: "LowcodeDesigner",
        component: () => import("../views/DesignerView.vue"),
        meta: {
          title: "页面设计",
          showLink: false,
          isVisible: "0",
          rank: 2,
          activeMenu: "/lowcode/pages",
        },
      },
      {
        path: "/lowcode/preview/:code",
        name: "LowcodePreview",
        component: () => import("../views/PreviewView.vue"),
        meta: {
          title: "页面预览",
          showLink: false,
          isVisible: "0",
          rank: 3,
          activeMenu: "/lowcode/pages",
        },
      },
    ],
  },
];

export default lowcodeRoutes;
