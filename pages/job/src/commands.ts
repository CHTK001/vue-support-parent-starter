/**
 * @pages/job 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>调度中心挂在采集调度系统的 /grp-scheduler 分组下；monitor 壳不装配本包
 * （plugin.job.manage.enable 默认 false）。matchPaths 逐条枚举，避免
 * /collect/job 前缀误伤 /collect/job-overview、/collect/job-log
 * （前缀匹配按「前缀 + /」判定，横线路径本就不会互命中，这里显式列出意图）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 调度中心的页面命令 */
export const jobCommands: PageCommandsConfig = {
  key: "job",
  groupLabel: "调度中心",
  groupLabelKey: "pageCommands.job.groupLabel",
  icon: "Timer",
  matchPaths: ["/collect/job-overview", "/collect/job", "/collect/remote-node", "/collect/job-log"],
  commands: [
    { id: "overview", title: "调度概览", titleKey: "pageCommands.job.overview", path: "/collect/job-overview", icon: "DataBoard" },
    { id: "job", title: "调度作业", titleKey: "pageCommands.job.job", path: "/collect/job", icon: "Timer" },
    { id: "remote-node", title: "远程节点", titleKey: "pageCommands.job.remote-node", path: "/collect/remote-node", icon: "Connection" },
    { id: "job-log", title: "作业日志", titleKey: "pageCommands.job.job-log", path: "/collect/job-log", icon: "Document" },
  ],
};

export default jobCommands;
