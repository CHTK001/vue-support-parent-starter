import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 采集宿主的信息架构；不改变各业务模块的能力归属。 */
export const resourceTabs = [
  { name: "/collect/resources", label: "数据连接", icon: "Coin" },
  { name: "/collect/remote-node", label: "执行节点", icon: "Connection" },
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
    { id: "operations", title: "调度运维", path: "/collect/job", icon: "AlarmClock" },
  ],
};
