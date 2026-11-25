/**
 * @pages/remote 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>远程连接是独立页面包（monitor 壳不装配本包）；path 用本包 canonical 路由。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 远程连接的页面命令 */
export const remoteCommands: PageCommandsConfig = {
  key: "remote",
  groupLabel: "远程连接",
  groupLabelKey: "pageCommands.remote.groupLabel",
  icon: "Link",
  matchPaths: ["/remote"],
  commands: [
    {
      id: "control",
      title: "远程连接",
      titleKey: "pageCommands.remote.control",
      path: "/remote/control",
      icon: "Link",
    },
  ],
};

export default remoteCommands;
