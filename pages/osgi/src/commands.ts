/**
 * @pages/osgi 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳展开 {@code osgiRoutes}（/grp-plugin「插件中心」分组 + 单叶子
 * /collect/osgi）；分组父节点不是可导航页面，matchPaths 只认叶子路径。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 插件中心的页面命令 */
export const osgiCommands: PageCommandsConfig = {
  key: "osgi",
  groupLabel: "插件中心",
  groupLabelKey: "pageCommands.osgi.groupLabel",
  icon: "Box",
  matchPaths: ["/collect/osgi"],
  commands: [
    {
      id: "osgi",
      title: "OSGi 插件",
      titleKey: "pageCommands.osgi.osgi",
      path: "/collect/osgi",
      hint: "插件安装 / 启停 / 卸载 / Gogo shell",
      icon: "Connection",
    },
  ],
};

export default osgiCommands;
