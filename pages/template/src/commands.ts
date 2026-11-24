/**
 * @pages/template 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。</p>
 *
 * <p><strong>本包不持有独立路由</strong>：模板管理（文档模板 + 消息模板）的页面与
 * API 本体在 {@code @pages/account}（monitor 壳的 /template 指向
 * {@code @pages/account/src/template/views/TemplateView.vue}，挂在「账号管理」分组下）。
 * 因此这里不声明任何命令；站在 /template 时，F2 由 @pages/account 的命令接管。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 模板管理的页面命令（页面本体在 @pages/account，留空） */
export const templateCommands: PageCommandsConfig = {
  key: "template",
  groupLabel: "模板管理",
  icon: "MagicStick",
  matchPaths: [],
  commands: [],
};

export default templateCommands;
