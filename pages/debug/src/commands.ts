/**
 * @pages/debug 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳把本包的浏览器调试、抓包与 PCAP 分析并进「分析管理」分组。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 调试中心的页面命令 */
export const debugCommands: PageCommandsConfig = {
  key: "debug",
  groupLabel: "调试中心",
  groupLabelKey: "pageCommands.debug.groupLabel",
  icon: "Tools",
  matchPaths: ["/debug", "/tshark", "/tshark-pcap"],
  commands: [
    {
      id: "debug",
      title: "调试中心",
      titleKey: "pageCommands.debug.debug",
      path: "/debug",
      hint: "元素 / 控制台 / 网络 / 应用 / 截屏",
      icon: "Tools",
    },
    { id: "tshark", title: "抓包分析", titleKey: "pageCommands.monitor.tshark", path: "/tshark", icon: "Aim" },
    { id: "tshark-pcap", title: "PCAP 分析", titleKey: "pageCommands.monitor.tshark-pcap", path: "/tshark-pcap", icon: "Document" },
  ],
};

export default debugCommands;
