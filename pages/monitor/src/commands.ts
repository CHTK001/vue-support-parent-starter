/**
 * @pages/monitor 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳经 {@code createMonitorRoutes()} / {@code createMonitorManageRoutes()}
 * 挂载服务管理组与隐藏管理页；告警 / 概览 / 抓包等监控侧页面由宿主路由表内联声明。
 * matchPaths 里 /tshark 前缀同时覆盖 /tshark-pcap（按「前缀 + /」判定）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 监控管理的页面命令 */
export const monitorCommands: PageCommandsConfig = {
  key: "monitor",
  groupLabel: "监控管理",
  groupLabelKey: "pageCommands.monitor.groupLabel",
  icon: "Monitor",
  matchPaths: [
    "/services",
    "/agents",
    "/discovery",
    "/online-nodes",
    "/alarms",
    "/alarm-policies",
    "/workbench",
    "/tshark",
  ],
  commands: [
    { id: "services", title: "服务管理", titleKey: "pageCommands.monitor.services", path: "/services", icon: "Link" },
    { id: "agents", title: "Agent 探针", titleKey: "pageCommands.monitor.agents", path: "/agents", icon: "Monitor" },
    { id: "discovery", title: "服务发现", titleKey: "pageCommands.monitor.discovery", path: "/discovery", icon: "Connection" },
    { id: "online-nodes", title: "在线节点", titleKey: "pageCommands.monitor.online-nodes", path: "/online-nodes", icon: "Connection" },
    { id: "alarms", title: "告警中心", titleKey: "pageCommands.monitor.alarms", path: "/alarms", icon: "Bell" },
    { id: "alarm-policies", title: "告警策略", titleKey: "pageCommands.monitor.alarm-policies", path: "/alarm-policies", icon: "Operation" },
    { id: "workbench", title: "监控概览", titleKey: "pageCommands.monitor.workbench", path: "/workbench", icon: "DataBoard" },
    { id: "tshark", title: "抓包分析", titleKey: "pageCommands.monitor.tshark", path: "/tshark", icon: "Aim" },
    { id: "tshark-pcap", title: "PCAP 分析", titleKey: "pageCommands.monitor.tshark-pcap", path: "/tshark-pcap", icon: "Document" },
  ],
};

export default monitorCommands;
