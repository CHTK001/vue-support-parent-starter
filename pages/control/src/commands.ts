/**
 * @pages/control 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳以 {@code createControlRoutes({ showLink: false })} 挂载本包：
 * WebRTC 远程控制不进侧边栏，路由保留（工作台等处 router.push 直达）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 设备远程控制的页面命令 */
export const controlCommands: PageCommandsConfig = {
  key: "control",
  groupLabel: "远程控制",
  groupLabelKey: "pageCommands.control.groupLabel",
  icon: "Connection",
  matchPaths: ["/control"],
  commands: [
    {
      id: "remote",
      title: "设备远程控制",
      titleKey: "pageCommands.control.remote",
      path: "/control/remote",
      hint: "WebRTC 桌面共享 + 键鼠遥控",
      icon: "Connection",
    },
  ],
};

export default controlCommands;
