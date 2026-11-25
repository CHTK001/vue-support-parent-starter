/**
 * @pages/channel 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳把本包的渠道页整体挂在 /channel-assets（账号管理分组）：
 * 渠道品牌表 / 绑定授权 / 模型开关 / 文生图都是同一页内的页签，不拆路由。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 渠道管理的页面命令 */
export const channelCommands: PageCommandsConfig = {
  key: "channel",
  groupLabel: "渠道管理",
  groupLabelKey: "pageCommands.channel.groupLabel",
  icon: "Connection",
  matchPaths: ["/channel-assets"],
  commands: [
    {
      id: "channel-assets",
      title: "渠道管理",
      titleKey: "pageCommands.channel.channel-assets",
      path: "/channel-assets",
      hint: "渠道品牌 / 绑定授权 / 模型开关",
      icon: "Connection",
    },
  ],
};

export default channelCommands;
