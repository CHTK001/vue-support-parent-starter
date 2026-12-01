import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 采集宿主的信息架构；不改变各业务模块的能力归属。 */
export const resourceTabs = [
  { name: "/collect/resources", label: "数据连接", icon: "Coin" },
  { name: "/collect/osgi", label: "扩展插件", icon: "Box" },
];

/** F2 与侧栏使用同一套业务名称，旧功能从页内导航进入。 */
export const collectNavigationCommands: PageCommandsConfig = {
  key: "collect-navigation",
  groupLabel: "采集管理",
  icon: "Collection",
  matchPaths: ["/collect", "/datalake"],
  commands: [
    { id: "collectors", title: "采集任务", path: "/collect/collector", icon: "Download" },
    { id: "runs", title: "运行记录", path: "/collect/run", icon: "Timer" },
    { id: "results", title: "采集结果", path: "/collect/record", icon: "Files" },
    { id: "resources", title: "资源管理", path: "/collect/resources", icon: "Coin" },
    { id: "dashboard", title: "平台概览", path: "/collect/dashboard", icon: "Odometer" },
    { id: "search", title: "结果检索", path: "/collect/search", icon: "Search" },
    { id: "job-overview", title: "调度概览", path: "/collect/job-overview", icon: "DataAnalysis" },
    { id: "jobs", title: "调度作业", path: "/collect/job", icon: "AlarmClock" },
    { id: "remote-node", title: "执行节点", path: "/collect/remote-node", icon: "Connection" },
    { id: "job-log", title: "作业日志", path: "/collect/job-log", icon: "Tickets" },
  ],
};
