/**
 * @pages/meta2d 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** IoT 组态页面命令 */
export const meta2dCommands: PageCommandsConfig = {
  key: "meta2d",
  groupLabel: "IoT 组态",
  groupLabelKey: "pageCommands.meta2d.groupLabel",
  icon: "Histogram",
  matchPaths: ["/meta2d"],
  commands: [
    {
      id: "projects",
      title: "组态工程",
      titleKey: "pageCommands.meta2d.projects",
      path: "/meta2d/projects",
      hint: "Meta2D 画布工程列表与新建",
      icon: "List",
    },
    {
      id: "datasources",
      title: "组态数据源",
      titleKey: "pageCommands.meta2d.datasources",
      path: "/meta2d/datasources",
      hint: "本地设备台账 / ThingsBoard 数据源台账",
      icon: "Connection",
    },
  ],
};

export default meta2dCommands;
