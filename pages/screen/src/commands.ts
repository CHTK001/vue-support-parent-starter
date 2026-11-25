/**
 * @pages/screen（包别名 {@code @pages/bigscreen}）的 F2 页面命令。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳以 {@code createBigScreenRoutes()} 挂载单页隐藏路由 /bigscreen
 * （七屏在页内以目录 + 舞台切换，不拆路由，URL 直达）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 可视化大屏的页面命令 */
export const screenCommands: PageCommandsConfig = {
  key: "bigscreen",
  groupLabel: "可视化大屏",
  groupLabelKey: "pageCommands.screen.groupLabel",
  icon: "DataBoard",
  matchPaths: ["/bigscreen"],
  commands: [
    {
      id: "bigscreen",
      title: "可视化大屏",
      titleKey: "pageCommands.screen.bigscreen",
      path: "/bigscreen",
      hint: "七屏展厅（目录 + 舞台切换）",
      icon: "DataBoard",
    },
  ],
};

export default screenCommands;
