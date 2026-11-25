/**
 * @pages/datalake 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳展开 {@code datalakeRoutes}（/grp-datalake 分组 + 单叶子）；
 * 后端能力随 datalake.enabled 装配，未启用时页面有空态兜底。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 数据中台的页面命令 */
export const datalakeCommands: PageCommandsConfig = {
  key: "datalake",
  groupLabel: "数据中台",
  groupLabelKey: "pageCommands.datalake.groupLabel",
  icon: "DataAnalysis",
  matchPaths: ["/datalake"],
  commands: [
    {
      id: "console",
      title: "数据中台",
      titleKey: "pageCommands.datalake.console",
      path: "/datalake/console",
      icon: "Coin",
    },
  ],
};

export default datalakeCommands;
