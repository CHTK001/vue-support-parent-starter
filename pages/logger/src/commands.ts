/**
 * @pages/logger 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳经 {@code createLoggerRoutes()} 挂载「日志中心」分组；
 * /logger 前缀覆盖全部六个叶子页。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 日志中心的页面命令 */
export const loggerCommands: PageCommandsConfig = {
  key: "logger",
  groupLabel: "日志中心",
  groupLabelKey: "pageCommands.logger.groupLabel",
  icon: "Document",
  matchPaths: ["/logger"],
  commands: [
    {
      id: "console",
      title: "实时控制台",
      titleKey: "pageCommands.logger.console",
      path: "/logger/console",
      icon: "Monitor",
    },
    {
      id: "search",
      title: "日志检索",
      titleKey: "pageCommands.logger.search",
      path: "/logger/search",
      icon: "Search",
    },
    {
      id: "apps",
      title: "应用实例",
      titleKey: "pageCommands.logger.apps",
      path: "/logger/apps",
      icon: "Menu",
    },
    {
      id: "trace",
      title: "链路追踪",
      titleKey: "pageCommands.logger.trace",
      path: "/logger/trace",
      icon: "Guide",
    },
    {
      id: "stats",
      title: "统计概览",
      titleKey: "pageCommands.logger.stats",
      path: "/logger/stats",
      icon: "DataAnalysis",
    },
    {
      id: "blocked",
      title: "SDK 封锁管理",
      titleKey: "pageCommands.logger.blocked",
      path: "/logger/blocked",
      icon: "Lock",
    },
  ],
};

export default loggerCommands;
