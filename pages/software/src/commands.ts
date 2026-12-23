/**
 * @pages/software 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由 {@code ./install.ts} 统一注册，
 * 按 matchPaths 匹配当前路由展示。path 一律为真实路由路径，禁止死链。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 检索分组页面命令 */
export const softwareCommands: PageCommandsConfig = {
  key: "software",
  groupLabel: "检索",
  icon: "Search",
  matchPaths: ["/software"],
  commands: [
    {
      id: "software-media",
      title: "影音检索",
      path: "/software/media",
      hint: "无 Key 的音乐 / 电影 / 剧集检索",
      icon: "VideoCamera",
      keywords: ["影音", "音乐", "电影", "剧集", "检索", "media"],
    },
    {
      id: "software-catalog",
      title: "软件管理",
      path: "/software/catalog",
      hint: "目录里扫描到的软件、版本与检查更新",
      icon: "List",
      keywords: ["软件", "管理", "版本", "catalog"],
    },
    {
      id: "software-providers",
      title: "提供商管理",
      path: "/software/providers",
      hint: "下载模板、版本来源与官网图标",
      icon: "SetUp",
      keywords: ["提供商", "模板", "provider"],
    },
    {
      id: "software-settings",
      title: "配置管理",
      path: "/software/settings",
      hint: "软件目录、分片下载、超时与扫描策略",
      icon: "Setting",
      keywords: ["配置", "目录", "扫描", "settings"],
    },
    {
      id: "software-jobs",
      title: "软件任务",
      path: "/software/jobs",
      hint: "扫描 / 检查 / 下载任务的异步进度",
      icon: "Odometer",
      keywords: ["任务", "进度", "job"],
    },
  ],
};

export default softwareCommands;
