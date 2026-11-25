/**
 * @pages/home 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>AI 图像生成工作台是独立页面包（B 端画廊形态）；monitor 壳不装配本包，
 * path 用本包 canonical 路由。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** AI 图像生成工作台的页面命令 */
export const homeCommands: PageCommandsConfig = {
  key: "home",
  groupLabel: "图像工作台",
  groupLabelKey: "pageCommands.home.groupLabel",
  icon: "Picture",
  matchPaths: ["/home"],
  commands: [
    {
      id: "home",
      title: "图像工作台",
      titleKey: "pageCommands.home.home",
      path: "/home",
      hint: "AI 图像生成任务 / 画廊",
      icon: "Picture",
    },
  ],
};

export default homeCommands;
