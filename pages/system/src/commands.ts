/**
 * @pages/system 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳已整体移除本包的 /manage/** 系统域页面（monitor 后端没有任何
 * /manage/** 实现，点了就是 404），仅保留宿主隐藏路由 /monitor/server
 * （监控大屏，组件确在本包）。因此这里只声明这一条命令。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 系统大屏的页面命令 */
export const systemCommands: PageCommandsConfig = {
  key: "system",
  groupLabel: "监控大屏",
  groupLabelKey: "pageCommands.system.groupLabel",
  icon: "DataBoard",
  matchPaths: ["/monitor/server"],
  commands: [
    {
      id: "monitor-server",
      title: "监控大屏",
      titleKey: "pageCommands.system.monitor-server",
      path: "/monitor/server",
      icon: "DataBoard",
    },
  ],
};

export default systemCommands;
