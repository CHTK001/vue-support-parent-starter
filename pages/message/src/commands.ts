/**
 * @pages/message 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>消息中心是独立应用（monitor 壳不装配本包：provider CRUD 所在的
 * message-starter 与 system-starter 有同名 Bean 冲突）；path 用本包
 * canonical 路由。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 消息中心的页面命令 */
export const messageCommands: PageCommandsConfig = {
  key: "message",
  groupLabel: "消息中心",
  groupLabelKey: "pageCommands.message.groupLabel",
  icon: "Message",
  matchPaths: ["/message"],
  commands: [
    { id: "provider", title: "消息提供商", titleKey: "pageCommands.message.provider", path: "/message/provider", icon: "Message" },
    { id: "log", title: "发送日志", titleKey: "pageCommands.message.log", path: "/message/log", icon: "Document" },
  ],
};

export default messageCommands;
