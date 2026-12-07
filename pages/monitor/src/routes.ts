/**
 * @pages/monitor 的路由收敛口 —— 监控侧能力只此一份声明。
 *
 * <p><strong>收敛后的形状</strong>：路由表由本包声明，宿主只做合并 ——
 * {@link createMonitorRoutes} 产出分组内的监控入口，{@link createMonitorManageRoutes} 产出
 * 各类管理页（隐藏路由，由列表页「打开管理」进入）。</p>
 *
 * <p><strong>边界</strong>：本包负责 Agent 探针、在线节点、告警、采集调度与时序指标。
 * 服务管理、服务发现、主机资产、远控、ACME 属于 {@code @pages/server}；
 * 数据源台账、数据库管理、备份与数据同步属于 {@code @pages/datasource}，宿主只做拼装。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import type { RouteConfigsTable } from "@repo/core";

/** {@link createMonitorManageRoutes} 的可选项 */
export interface MonitorRoutesOptions {
  /**
   * 侧边栏高亮回指的路由路径。
   *
   * <p>管理页全部 {@code showLink:false}（不进侧边栏），从列表点进去后侧边栏仍要
   * 停在所属分组上，靠的就是 {@code activeMenu}。各宿主的前缀不同
   * （监控台用 {@code /services}，单宿主应用可省略），所以由宿主传入。</p>
   */
  activeMenu?: string;
}

/**
 * 生成监控侧的可见入口，由宿主组合进服务管理分组。
 * @returns 可展开进分组 children 的路由数组
 */
export function createMonitorRoutes(): RouteConfigsTable[] {
  return [
    {
      path: "/agents",
      name: "Agents",
      component: () => import("./views/agents/ScAgentList.vue"),
      meta: { title: "Agent 探针", icon: "Monitor", showLink: true, rank: 15 },
    },
    {
      path: "/speedtest",
      name: "SpeedTest",
      component: () => import("@pages/speedtest/src/views/SpeedTestView.vue"),
      meta: { title: "网络测速", icon: "DataLine", showLink: true, rank: 16 },
    },
  ];
}

/**
 * 生成监控侧管理页的隐藏路由（不进侧边栏，由列表页「打开管理」进入）。
 *
 * <p>全部条目挂在顶层隐藏区，不能塞进分组 children：菜单过滤
 * （{@code getShowStaticAndDynamicMenuList}）的「顶层 isVisible=0 剔除」不递归，
 * 挂在分组下时子项的 {@code showLink:false} 拦不住，会被渲染进侧边栏。</p>
 *
 * @param options 可选项，主要是 activeMenu
 * @returns 可直接展开进宿主路由树的数组
 */
export function createMonitorManageRoutes(options: MonitorRoutesOptions = {}): RouteConfigsTable[] {
  const activeMenu = options.activeMenu || "/services";

  return [
    {
      path: "/online-nodes",
      name: "OnlineNodes",
      component: () => import("./views/OnlineNodesView.vue"),
      meta: { title: "在线节点", icon: "Connection", showLink: false, activeMenu },
    },
    {
      // 采集调度：监控侧采集任务的增删改查与触发入口。
      // 历史上是旧 App.vue 的页签，宿主接管路由后漏挂；按用户决策以隐藏路由回归（直达 URL，不进侧边栏）。
      path: "/collect-tasks",
      name: "CollectTasks",
      component: () => import("./views/tasks/ScTaskList.vue"),
      meta: { title: "采集调度", icon: "Timer", showLink: false, activeMenu, reuseOnQueryChange: true },
    },
  ];
}
