/**
 * @pages/hotsport 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>系统指标（hotspot agent 观测台）是独立应用；monitor 壳不装配本包
 * （monitor 侧的 APM 观测走 @pages/apm）。matchPaths 逐条枚举各叶子路径。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 系统指标观测台的页面命令 */
export const hotsportCommands: PageCommandsConfig = {
  key: "hotsport",
  groupLabel: "系统指标",
  groupLabelKey: "pageCommands.hotsport.groupLabel",
  icon: "DataLine",
  matchPaths: [
    "/dashboard",
    "/traces",
    "/dependencies",
    "/topology",
    "/services",
    "/endpoints",
    "/errors",
    "/leaks",
    "/jvm",
    "/logs",
    "/realtime-log",
    "/alerts",
    "/agent",
    "/settings",
  ],
  commands: [
    { id: "dashboard", title: "总览看板", titleKey: "pageCommands.hotsport.dashboard", path: "/dashboard", icon: "DataBoard" },
    { id: "traces", title: "调用链路", titleKey: "pageCommands.hotsport.traces", path: "/traces", icon: "Guide" },
    { id: "dependencies", title: "依赖拓扑", titleKey: "pageCommands.hotsport.dependencies", path: "/dependencies", icon: "Share" },
    { id: "topology", title: "系统拓扑", titleKey: "pageCommands.hotsport.topology", path: "/topology", icon: "Share" },
    { id: "services", title: "服务列表", titleKey: "pageCommands.hotsport.services", path: "/services", icon: "Menu" },
    { id: "endpoints", title: "端点分析", titleKey: "pageCommands.hotsport.endpoints", path: "/endpoints", icon: "DataLine" },
    { id: "errors", title: "错误排行", titleKey: "pageCommands.hotsport.errors", path: "/errors", icon: "Warning" },
    { id: "leaks", title: "资源泄漏", titleKey: "pageCommands.hotsport.leaks", path: "/leaks", icon: "Warning" },
    { id: "jvm", title: "JVM 指标", titleKey: "pageCommands.hotsport.jvm", path: "/jvm", icon: "Cpu" },
    { id: "logs", title: "日志", titleKey: "pageCommands.hotsport.logs", path: "/logs", icon: "Document" },
    { id: "realtime-log", title: "实时日志", titleKey: "pageCommands.hotsport.realtime-log", path: "/realtime-log", icon: "Document" },
    { id: "alerts", title: "告警中心", titleKey: "pageCommands.hotsport.alerts", path: "/alerts", icon: "Bell" },
    { id: "agent", title: "Agent 中心", titleKey: "pageCommands.hotsport.agent", path: "/agent", icon: "Cpu" },
    { id: "settings", title: "接口设置", titleKey: "pageCommands.hotsport.settings", path: "/settings", icon: "Setting" },
  ],
};

export default hotsportCommands;
