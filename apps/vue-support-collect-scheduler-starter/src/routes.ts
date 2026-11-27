/**
 * 采集调度系统宿主路由（跨系统的部分）。
 *
 * <p><strong>为什么这里允许放宿主层视图</strong>：本文件只放<b>跨系统聚合页</b>，
 * 即同时依赖两个以上 pages 包、无法归到单侧而不引入包间环依赖的页面。
 * 平台总览（DashboardView）同时读采集、调度、数据源三侧数据，放 @pages/collect
 * 或 @pages/job 任一侧都会造成互相依赖成环；因此它作为「app 级聚合视图」
 * 留在宿主，属于业务归 pages 约定的显式例外，不是业务副本。</p>
 *
 * <p>数据源管理页的合并同理：路由表与「类型→路径」映射在 @pages/datasource 声明，
 * 本文件只做合并，不抄第二份。</p>
 *
 * <p>原始路由由各 pages 模块维护；宿主在本文件组合成五个业务入口，main.ts 只装配。</p>
 *
 * <p>为什么不把平台总览塞进任一侧：它既读采集指标（流程/任务/结果/变量/数据源）
 * 又读调度概览（/v2/scheduler/summary），放哪边都会造成两个 pages 互相依赖成环。
 * 这与后端把「调度控制台」放在系统模块而非采集/调度模块是同一个道理。</p>
 */
import type { RouteConfigsTable } from "@repo/core";
// 深导入 src/routes 而不是包根：包根 index.ts 有 registerMenuViewModules 顶层副作用，
// 会把整个 api/组件桶拖进主 chunk；本文件只需要路由工厂。
import { createDatasourceManageRoutes } from "@pages/datasource/src/routes";
// 数据源运行时配置页（@pages/datasource-hub）：Calcite 联邦 / 分库分表规则的
// 运行期页面配置；与 @pages/datasource 的台账/管理页互补，宿主只做合并。
import { createDatasourceHubRoutes } from "@pages/datasource-hub/src/routes";
// 宿主源码组合使用确定路径，避免各 dev 壳的包根 / src alias 口径不同造成双 src。
import { collectRoutes } from "../../../pages/collect/src/routes";
import { jobRoutes } from "../../../pages/job/src/routes";
import { osgiRoutes } from "../../../pages/osgi/src/routes";

/** 宿主决定菜单展示；原模块保留原始路由与业务实现供其它应用复用。 */
function leaves(routes: RouteConfigsTable[]): RouteConfigsTable[] {
  return routes.flatMap(route => route.children?.length
    ? leaves(route.children as RouteConfigsTable[])
    : [route]);
}

const visible: Record<string, { title: string; icon: string; rank: number }> = {
  "/collect/collector": { title: "采集任务", icon: "Download", rank: 0 },
  "/collect/run": { title: "运行记录", icon: "Timer", rank: 1 },
  "/collect/record": { title: "采集结果", icon: "Files", rank: 2 },
  "/collect/job": { title: "调度运维", icon: "AlarmClock", rank: 4 },
};
const resourcePaths = new Set(["/collect/datasource/list", "/collect/remote-node", "/collect/osgi"]);
const operationsPaths = new Set(["/collect/job", "/collect/job-overview", "/collect/job-log"]);
const pageTitles: Record<string, string> = {
  "/collect/search": "全文检索",
  "/collect/datasource/list": "数据连接",
  "/collect/remote-node": "执行节点",
  "/collect/osgi": "扩展插件",
  "/collect/job-overview": "调度监控",
  "/collect/job-log": "派发日志",
};

/** 隐藏项全部放顶级，避免静态菜单对 children 的过滤差异使旧菜单重新露出。 */
const moduleRoutes = leaves([...collectRoutes, ...jobRoutes, ...osgiRoutes]).map(route => {
  const item = visible[route.path];
  const resource = resourcePaths.has(route.path);
  const operations = operationsPaths.has(route.path);
  const activeMenu = resource ? "/collect/resources" : operations ? "/collect/job"
    : route.path === "/collect/search" ? "/collect/record"
      : route.path === "/collect/task" ? "/collect/run" : "/collect/collector";
  return {
    ...route,
    ...(resource ? { component: () => import("./views/ResourceWorkspace.vue") } : {}),
    meta: {
      ...route.meta,
      ...(item ?? {}),
      ...(pageTitles[route.path] ? { title: pageTitles[route.path] } : {}),
      showLink: Boolean(item),
      isVisible: item ? "1" : "0",
      activeMenu: item ? route.path : activeMenu,
      // 资源页只挂载当前模块，切走即卸载，避免隐藏插件页面继续轮询。
      ...(resource ? { keepAlive: false } : {}),
      ...(operations ? { collectWorkspace: "operations" } : {}),
    },
  } as RouteConfigsTable;
});

/** 宿主完整路由：五个侧栏入口 + 页内功能 + 隐藏兼容路径。 */
export const hostRoutes: RouteConfigsTable[] = [
  {
    // 框架登录成功跳 HOME_URL（/home），直接进入采集任务。
    path: "/home",
    name: "CollectHome",
    redirect: "/collect/collector",
    meta: { title: "平台首页", showLink: false },
  },
  {
    path: "/collect/dashboard",
    name: "CollectDashboard",
    component: () => import("./views/DashboardView.vue"),
    meta: { title: "平台概览", icon: "Odometer", showLink: false, keepAlive: true, isVisible: "0", activeMenu: "/collect/job", collectWorkspace: "operations" },
  },
  ...moduleRoutes.filter(route => visible[route.path] && route.path !== "/collect/job"),
  {
    path: "/collect/resources",
    name: "CollectResources",
    component: () => import("./views/ResourceWorkspace.vue"),
    meta: { title: "资源管理", icon: "Coin", showLink: true, isVisible: "1", rank: 3 },
  },
  ...moduleRoutes.filter(route => route.path === "/collect/job"),
  ...moduleRoutes.filter(route => !visible[route.path]),
  // 原分组地址兼容到新的业务入口。
  { path: "/grp-collect", redirect: "/collect/collector", meta: { showLink: false } },
  { path: "/grp-scheduler", redirect: "/collect/job", meta: { showLink: false } },
  { path: "/grp-plugin", redirect: "/collect/osgi", meta: { showLink: false } },
  // 数据源管理页（隐藏路由，由数据源列表的「打开管理」进入）。
  // 路由表与「类型→路径」映射都在 @pages/datasource 里声明，本文件只做合并 ——
  // 以前这里自己抄一份，抄漏了 Prometheus，于是只有 Prometheus 数据源点「打开管理」
  // 会弹「当前应用未注册 /prometheus 管理页」。抄两份必然漂，改成收敛到模块一处。
  ...createDatasourceManageRoutes({ activeMenu: "/collect/resources" }),

  // 数据源运行时配置页（/datasource-hub，隐藏路由）：Calcite 联邦 / 分库分表
  // 运行期实时配置；侧边栏高亮回指本应用的采集侧数据源列表。
  ...createDatasourceHubRoutes({ activeMenu: "/collect/resources" }),
];

export default hostRoutes;
