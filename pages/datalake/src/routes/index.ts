/**
 * 数据湖控制台路由。
 *
 * 后端能力在独立部署壳（spring-api-support-datalake-starter，/v2/datalake/**）；
 * 页面：驾驶舱 / 服务管理（含服务配置与编排配置）/ 订阅注册表 / 全局数据 / Sink 管理 / 数据历史 / 时间回溯。
 */
import type { RouteConfigsTable } from "@repo/core";

/** 数据湖页面集合。 */
export const datalakeRoutes: RouteConfigsTable[] = [
  {
    path: "/datalake/overview",
    name: "DatalakeOverview",
    component: () => import("../views/OverviewView.vue"),
    meta: { title: "驾驶舱", icon: "DataLine", showLink: true, keepAlive: true, rank: 1, isVisible: "1" },
  },
  {
    path: "/datalake/services",
    name: "DatalakeServiceManage",
    component: () => import("../views/ServiceManageView.vue"),
    meta: { title: "服务管理", icon: "Files", showLink: true, keepAlive: true, rank: 2, isVisible: "1" },
  },
  {
    path: "/datalake/services/new",
    name: "DatalakeServiceCreate",
    // 新建服务沿用完整表单（含基本信息 / 采集器 / 全局绑定 / 入站联调）；已存在的服务进入编排工作台（ReFlowGraph 星轨 / 蓝图两种布局）。
    component: () => import("../views/ServiceConfigView.vue"),
    meta: {
      title: "新建服务",
      showLink: false,
      isVisible: "0",
      rank: 3,
      activeMenu: "/datalake/services",
    },
  },
  {
    path: "/datalake/services/:id",
    name: "DatalakeServiceConfig",
    component: () => import("../views/ServiceStudioView.vue"),
    meta: {
      title: "服务配置",
      showLink: false,
      isVisible: "0",
      rank: 3,
      keepAlive: true,
      activeMenu: "/datalake/services",
    },
  },
  {
    path: "/datalake/subscriptions",
    name: "DatalakeSubscriptionManage",
    component: () => import("../views/SubscriptionView.vue"),
    meta: { title: "订阅注册表", icon: "Bell", showLink: true, keepAlive: true, rank: 4, isVisible: "1" },
  },
  {
    path: "/datalake/data",
    name: "DatalakeDataExplore",
    component: () => import("../views/DataExploreView.vue"),
    // 全局数据：跨服务/管线检索历史事件，实时跟随即最新 seq 轮询。
    meta: { title: "全局数据", icon: "Grid", showLink: true, keepAlive: true, rank: 5, isVisible: "1", reuseOnQueryChange: true },
  },
  {
    path: "/datalake/sinks",
    name: "DatalakeSinkManage",
    component: () => import("../views/SinkManageView.vue"),
    meta: { title: "Sink 管理", icon: "Connection", showLink: true, keepAlive: true, rank: 6, isVisible: "1" },
  },
  {
    path: "/datalake/history",
    name: "DatalakeHistoryManage",
    component: () => import("../views/HistoryView.vue"),
    // query 变化（pageNum/pageSize/serviceId 等）不重挂载页面：宿主默认按 fullPath 作 key，
    // 组件内分页/筛选状态会被重挂载洗回默认值（已实测「第 2 / 1 页」空表）。
    meta: { title: "数据历史", icon: "Clock", showLink: true, keepAlive: true, rank: 7, isVisible: "1", reuseOnQueryChange: true },
  },
  {
    path: "/datalake/travel",
    name: "DatalakeTravel",
    component: () => import("../views/TravelView.vue"),
    // 时间回溯：原始行记录与数据库变更历史（/v2/travel/**），回滚只做预览。
    meta: { title: "时间回溯", icon: "Timer", showLink: true, keepAlive: true, rank: 8, isVisible: "1", reuseOnQueryChange: true },
  },
  {
    path: "/datalake/pipelines",
    name: "DatalakePipelineManage",
    component: () => import("../views/PipelineManageView.vue"),
    meta: { title: "编排管理", icon: "Share", showLink: true, keepAlive: true, rank: 5, isVisible: "1" },
  },
  {
    path: "/datalake/console",
    name: "DatalakeConsole",
    component: () => import("../views/DatalakeView.vue"),
    meta: { title: "投递配置（旧）", icon: "Coin", showLink: false, keepAlive: true, rank: 91, isVisible: "0" },
  },
];

export default datalakeRoutes;
