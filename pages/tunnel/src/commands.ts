/**
 * @pages/tunnel 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳经 {@code createTunnelRoutes()} 挂载 /grp-tunnel 分组 + 单叶子
 * /tunnel（ngrok 与 Cloudflare Tunnel 是同一页内的新增映射选项，不拆路由）。
 * 旧路径 /tunnels/ngrok、/tunnels/cloudflared 是隐藏重定向，不作为命令。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 内网穿透的页面命令 */
export const tunnelCommands: PageCommandsConfig = {
  key: "tunnel",
  groupLabel: "内网穿透",
  groupLabelKey: "pageCommands.tunnel.groupLabel",
  icon: "Connection",
  matchPaths: ["/tunnel"],
  commands: [
    {
      id: "tunnel",
      title: "内网穿透",
      titleKey: "pageCommands.tunnel.tunnel",
      path: "/tunnel",
      hint: "ngrok / Cloudflare Tunnel 映射管理",
      icon: "Connection",
    },
  ],
};

export default tunnelCommands;
