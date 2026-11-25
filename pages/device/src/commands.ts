/**
 * @pages/device 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳挂载本包：/device-assets、/device-providers 进侧边栏；
 * /device/events 等日志页与 /device/screen|wall|preview|video-wall 是隐藏路由
 * （大屏 / 预览从资产页按钮或右键进入）。matchPaths 同时枚举 /device 前缀与
 * 两个不带 /device 前缀的资产路径；/device 前缀不会误伤 /device-assets
 * （前缀匹配按「前缀 + /」判定）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 设备资产的页面命令 */
export const deviceCommands: PageCommandsConfig = {
  key: "device",
  groupLabel: "设备资产",
  groupLabelKey: "pageCommands.device.groupLabel",
  icon: "Monitor",
  matchPaths: ["/device", "/device-assets", "/device-providers"],
  commands: [
    { id: "assets", title: "设备资产", titleKey: "pageCommands.device.assets", path: "/device-assets", icon: "Monitor" },
    { id: "providers", title: "提供商配置", titleKey: "pageCommands.device.providers", path: "/device-providers", icon: "Setting" },
    { id: "events", title: "设备日志", titleKey: "pageCommands.device.events", path: "/device/events", icon: "Document" },
    { id: "alarm", title: "告警日志", titleKey: "pageCommands.device.alarm", path: "/device/alarm", icon: "Bell" },
    { id: "access", title: "门禁记录", titleKey: "pageCommands.device.access", path: "/device/access", icon: "Key" },
    { id: "vehicle-pass", title: "过车记录", titleKey: "pageCommands.device.vehicle-pass", path: "/device/vehicle-pass", icon: "Van" },
    { id: "metric-history", title: "传感器记录", titleKey: "pageCommands.device.metric-history", path: "/device/metric-history", icon: "DataLine" },
    { id: "screen", title: "设备大屏", titleKey: "pageCommands.device.screen", path: "/device/screen", icon: "DataBoard" },
    { id: "wall", title: "设备大屏（独立窗口）", titleKey: "pageCommands.device.wall", path: "/device/wall", icon: "DataBoard" },
    { id: "preview", title: "视频预览", titleKey: "pageCommands.device.preview", path: "/device/preview", icon: "VideoCamera" },
    { id: "video-wall", title: "视频墙", titleKey: "pageCommands.device.video-wall", path: "/device/video-wall", icon: "VideoCamera" },
  ],
};

export default deviceCommands;
