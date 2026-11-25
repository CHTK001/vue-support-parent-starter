/**
 * @pages/collect 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>采集平台是独立应用（后端 18190，monitor 壳不装配本包）；path 用本包
 * 路由工厂的 canonical 路径。matchPaths 逐条枚举，避免前缀 /collect 误伤
 * 同前缀的 OSGi（/collect/osgi）与调度（/collect/job*）页面。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 数据采集平台的页面命令 */
export const collectCommands: PageCommandsConfig = {
  key: "collect",
  groupLabel: "数据采集",
  groupLabelKey: "pageCommands.collect.groupLabel",
  icon: "Collection",
  matchPaths: [
    "/grp-collect",
    "/collect/collector",
    "/collect/run",
    "/collect/record",
    "/collect/search",
    "/collect/datasource",
    "/collect/design",
    "/collect/task",
    "/collect/variable",
    "/collect/function",
    "/collect/notice",
  ],
  commands: [
    {
      id: "collector",
      title: "采集器管理",
      titleKey: "pageCommands.collect.collector",
      path: "/collect/collector",
    },
    {
      id: "run",
      title: "运行记录",
      titleKey: "pageCommands.collect.run",
      path: "/collect/run",
    },
    {
      id: "record",
      title: "采集结果",
      titleKey: "pageCommands.collect.record",
      path: "/collect/record",
    },
    {
      id: "search",
      title: "结果检索",
      titleKey: "pageCommands.collect.search",
      path: "/collect/search",
    },
    {
      id: "datasource",
      title: "数据源",
      titleKey: "pageCommands.collect.datasource",
      path: "/collect/datasource/list",
    },
    {
      id: "design",
      title: "流程设计",
      titleKey: "pageCommands.collect.design",
      path: "/collect/design",
    },
    {
      id: "task",
      title: "任务监控",
      titleKey: "pageCommands.collect.task",
      path: "/collect/task",
    },
    {
      id: "variable",
      title: "变量管理",
      titleKey: "pageCommands.collect.variable",
      path: "/collect/variable",
    },
    {
      id: "function",
      title: "函数库",
      titleKey: "pageCommands.collect.function",
      path: "/collect/function",
    },
    {
      id: "notice",
      title: "执行通知",
      titleKey: "pageCommands.collect.notice",
      path: "/collect/notice",
    },
  ],
};

export default collectCommands;
