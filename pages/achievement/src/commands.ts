/**
 * @pages/achievement 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳当前不装配本包（2026-11-02 曾并入后移除，见宿主 router 头注）；
 * path 用本包路由工厂的 canonical 路径。路由 meta.title 是 i18n key
 * （menu.achievement.*），这里直接给中文文案。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 成果域的页面命令 */
export const achievementCommands: PageCommandsConfig = {
  key: "achievement",
  groupLabel: "成果管理",
  groupLabelKey: "pageCommands.achievement.groupLabel",
  icon: "Trophy",
  matchPaths: ["/achievement"],
  commands: [
    { id: "manage", title: "成果管理", titleKey: "pageCommands.achievement.manage", path: "/achievement/manage" },
    { id: "mine", title: "我的成果", titleKey: "pageCommands.achievement.mine", path: "/achievement/mine" },
  ],
};

export default achievementCommands;
