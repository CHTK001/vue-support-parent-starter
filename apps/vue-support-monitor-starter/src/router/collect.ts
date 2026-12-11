/** 监控宿主装配采集管理；业务页面与接口继续由 collect/job 提供。 */
import type { RouteConfigsTable } from "@repo/core";
import { collectRoutes } from "../../../../pages/collect/src/routes";
import { jobRoutes } from "../../../../pages/job/src/routes";
import { datalakeRoutes } from "../../../../pages/datalake/src/routes";

function leaves(routes: RouteConfigsTable[]): RouteConfigsTable[] {
  return routes.flatMap(route => route.children?.length
    ? leaves(route.children as RouteConfigsTable[]) : [route]);
}

const entries: Record<string, { title: string; rank: number }> = {
  "/collect/collector": { title: "采集任务", rank: 1 },
  "/collect/run": { title: "运行记录", rank: 2 },
  "/collect/record": { title: "采集结果", rank: 3 },
  "/collect/search": { title: "结果检索", rank: 4 },
  "/collect/job-overview": { title: "调度概览", rank: 5 },
  "/collect/job": { title: "调度作业", rank: 6 },
  "/collect/remote-node": { title: "执行节点", rank: 7 },
  "/collect/job-log": { title: "作业日志", rank: 8 },
};
const routes = leaves([...collectRoutes, ...jobRoutes])
  .filter(route => !["/collect/datasource/list", "/collect/-ovx", "/datalake/console"].includes(route.path))
  .map(route => {
    const entry = entries[route.path];
    return {
      ...route,
      meta: {
        ...route.meta,
        ...entry,
        showLink: Boolean(entry),
        isVisible: entry ? "1" : "0",
        datasourceApiModule: "collect",
        activeMenu: entry ? route.path
          : route.path === "/collect/search" ? "/collect/record"
            : route.path === "/collect/task" ? "/collect/run" : "/collect/collector",
      },
    } as RouteConfigsTable;
  });

/** 采集管理分组：采集器与它的下游（运行记录 / 采集结果 / 结果检索） */
const COLLECT_PATHS = new Set([
  "/collect/collector",
  "/collect/run",
  "/collect/record",
  "/collect/search",
]);

/** 调度注册分组：调度侧的任务/节点/日志（由 @pages/job 提供） */
const SCHEDULE_PATHS = new Set([
  "/collect/job-overview",
  "/collect/job",
  "/collect/remote-node",
  "/collect/job-log",
]);

/** 隐藏路由放顶层；数据连接与插件沿用监控宿主已有入口。 */
export const collectManagementRoutes: RouteConfigsTable[] = [
  /* 采集管理与调度注册拆成两个一级菜单（用户 2026-12-10 反馈「菜单显示有问题，
     两个一级菜单分开存放」）：采集侧是「把数据抓回来」，调度侧是「什么时候跑」，
     混在一组里 8 个叶子挤在同一栏，扫读时要靠读名字区分归属。 */
  {
    path: "/grp-collect",
    name: "GroupCollect",
    meta: { title: "数据抓取", icon: "Download", showLink: true, rank: 7 },
    children: routes.filter(route => entries[route.path] && COLLECT_PATHS.has(route.path)),
  },
  {
    path: "/grp-schedule",
    name: "GroupSchedule",
    meta: { title: "调度注册", icon: "Timer", showLink: true, rank: 8 },
    children: routes.filter(route => entries[route.path] && SCHEDULE_PATHS.has(route.path)),
  },
  /* 数据湖：编排 / 投递目标 / 采集器 / 订阅自成一套业务，与抓取分进程部署，
     因此单独一级菜单而不是挂在采集器里的一个面板。路由的 showLink 由数据湖包自己声明，
     这里只过滤隐藏项（服务配置页、旧投递配置页），不再强行全部显示。 */
  {
    path: "/grp-datalake",
    name: "GroupDatalake",
    meta: { title: "数据湖", icon: "Coin", showLink: true, rank: 9 },
    children: datalakeRoutes
      .map(route => ({
        ...route,
        meta: {
          ...route.meta,
          // 隐藏路由（服务配置页 / 旧投递配置页）必须照常注册，只是不进菜单；
          // 按 showLink 过滤会把它们从路由表里删掉，导致「新建服务」跳到 404。
          showLink: route.meta?.showLink !== false,
          isVisible: route.meta?.showLink !== false ? "1" : "0",
        },
      })) as RouteConfigsTable[],
  },
  ...routes.filter(route => !entries[route.path]),
];
