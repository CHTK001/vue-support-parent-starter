/** 监控宿主装配采集管理；业务页面与接口继续由 collect/job 提供。 */
import type { RouteConfigsTable } from "@repo/core";
import { collectRoutes } from "../../../../pages/collect/src/routes";
import { jobRoutes } from "../../../../pages/job/src/routes";

function leaves(routes: RouteConfigsTable[]): RouteConfigsTable[] {
  return routes.flatMap(route => route.children?.length
    ? leaves(route.children as RouteConfigsTable[]) : [route]);
}

const entries: Record<string, { title: string; rank: number }> = {
  "/collect/collector": { title: "采集任务", rank: 1 },
  "/collect/run": { title: "运行记录", rank: 2 },
  "/collect/record": { title: "采集结果", rank: 3 },
  "/collect/job": { title: "调度运维", rank: 4 },
};
const routes = leaves([...collectRoutes, ...jobRoutes])
  .filter(route => !["/collect/datasource/list", "/collect/-ovx", "/datalake/console"].includes(route.path))
  .map(route => {
    const entry = entries[route.path];
    const scheduler = ["/collect/job", "/collect/job-overview", "/collect/job-log", "/collect/remote-node"].includes(route.path);
    return {
      ...route,
      meta: {
        ...route.meta,
        ...entry,
        showLink: Boolean(entry),
        isVisible: entry ? "1" : "0",
        datasourceApiModule: "collect",
        activeMenu: entry ? route.path : scheduler ? "/collect/job"
          : route.path === "/collect/search" ? "/collect/record"
            : route.path === "/collect/task" ? "/collect/run" : "/collect/collector",
        ...(scheduler ? { collectWorkspace: "operations" } : {}),
      },
    } as RouteConfigsTable;
  });

/** 隐藏路由放顶层；数据连接与插件沿用监控宿主已有入口。 */
export const collectManagementRoutes: RouteConfigsTable[] = [
  {
    path: "/grp-collect",
    name: "GroupCollect",
    meta: { title: "采集管理", icon: "Download", showLink: true, rank: 6 },
    children: routes.filter(route => entries[route.path]),
  },
  ...routes.filter(route => !entries[route.path]),
  {
    path: "/datalake/console",
    name: "DatalakeConsole",
    redirect: { path: "/collect/collector", query: { panel: "delivery" } },
    meta: { title: "投递与订阅配置", showLink: false, isVisible: "0", activeMenu: "/collect/collector" },
  },
];
