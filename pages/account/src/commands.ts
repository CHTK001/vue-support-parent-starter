/**
 * @pages/account 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径（监控壳装配后的实际地址），禁止臆造死链。</p>
 *
 * <p>监控壳的「账号管理」分组只挂了账号资产 / 密钥 / 渠道 / 模板 / 发送日志；
 * 模板族的打印机 / 调用日志 / 消息模板是 templateChildRoutes 隐藏路由（真实可达，
 * 由模板工作台 router.push 命中），设计器 / 预览带 :id 参数不列为快捷命令。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 账号管理域的页面命令 */
export const accountCommands: PageCommandsConfig = {
  key: "account",
  groupLabel: "账号管理",
  groupLabelKey: "pageCommands.account.groupLabel",
  icon: "Key",
  matchPaths: ["/account-assets", "/secret-assets", "/channel-assets", "/template", "/send-logs"],
  commands: [
    { id: "account-assets", title: "账号资产", titleKey: "pageCommands.account.account-assets", path: "/account-assets", icon: "User" },
    { id: "secret-assets", title: "密钥管理", titleKey: "pageCommands.account.secret-assets", path: "/secret-assets", icon: "Lock" },
    { id: "channel-assets", title: "渠道管理", titleKey: "pageCommands.account.channel-assets", path: "/channel-assets", icon: "Connection" },
    { id: "template", title: "模板管理", titleKey: "pageCommands.account.template", path: "/template", icon: "Document" },
    { id: "template-printer", title: "打印机管理", titleKey: "pageCommands.account.template-printer", path: "/template/printer", icon: "Printer" },
    { id: "template-logs", title: "调用日志", titleKey: "pageCommands.account.template-logs", path: "/template/logs", icon: "DocumentCopy" },
    { id: "template-message", title: "消息模板", titleKey: "pageCommands.account.template-message", path: "/template/message", icon: "Message" },
    { id: "send-logs", title: "发送日志", titleKey: "pageCommands.account.send-logs", path: "/send-logs", icon: "Promotion" },
  ],
};

export default accountCommands;
