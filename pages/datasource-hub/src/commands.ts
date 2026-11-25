/**
 * @pages/datasource-hub 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>单页隐藏路由（默认不进侧边栏）：Calcite 联邦 / 分库分表规则的运行期
 * 实时配置，与数据源台账（@pages/datasource）互补。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 数据源运行时管理的页面命令 */
export const datasourceHubCommands: PageCommandsConfig = {
  key: "datasource-hub",
  groupLabel: "数据源运行时",
  groupLabelKey: "pageCommands.datasource-hub.groupLabel",
  icon: "Coin",
  matchPaths: ["/datasource-hub"],
  commands: [
    {
      id: "hub",
      title: "数据源运行时",
      titleKey: "pageCommands.datasource-hub.hub",
      path: "/datasource-hub",
      hint: "概览 / Calcite 联邦 / 分库分表 / 物理表管理",
      icon: "Coin",
    },
  ],
};

export default datasourceHubCommands;
