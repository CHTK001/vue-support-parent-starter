import type { RouteConfigsTable } from "@repo/core";

/**
 * IoT 组态（Meta2D）路由。
 *
 * <p>路由与页面同出本包，宿主（monitor 应用）只做一行展开。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
export const meta2dRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-meta2d",
    name: "GroupMeta2d",
    meta: { title: "IoT 组态", icon: "Histogram", showLink: true, rank: 17 },
    children: [
      {
        path: "/meta2d/projects",
        name: "Meta2dProjects",
        component: () => import("../views/Meta2dProjectList.vue"),
        meta: { title: "组态工程", icon: "List", showLink: true, keepAlive: true, rank: 1 },
      },
      {
        path: "/meta2d/datasources",
        name: "Meta2dDatasources",
        component: () => import("../views/Meta2dDatasourceList.vue"),
        meta: { title: "组态数据源", icon: "Connection", showLink: true, keepAlive: true, rank: 2 },
      },
      {
        path: "/meta2d/studio/:projectId",
        name: "Meta2dStudio",
        component: () => import("../views/Meta2dStudio.vue"),
        meta: { title: "组态设计器", icon: "Edit", showLink: false, rank: 3 },
      },
    ],
  },
];

/**
 * 与 `createControlRoutes` 同构的路由创建方法，参数反射回 `meta.showLink`。
 *
 * @param options 路由选项
 * @param options.showLink 是否在侧边栏显示（只作用于分组与已显示的子项）
 * @returns 路由表
 */
export function createMeta2dRoutes({ showLink }: { showLink?: boolean } = {}): RouteConfigsTable[] {
  return meta2dRoutes.map((r) => ({
    ...r,
    meta: { ...r.meta, showLink: showLink === undefined ? r.meta?.showLink : showLink },
    children: r.children?.map((child) => ({
      ...child,
      meta: {
        ...child.meta,
        // 设计器页本身永不出现在菜单里（需要工程 ID），不受 showLink 影响。
        showLink: child.meta?.showLink === false
          ? false
          : (showLink === undefined ? child.meta?.showLink : showLink),
      },
    })),
  }));
}
