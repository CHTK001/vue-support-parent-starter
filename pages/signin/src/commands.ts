/**
 * @pages/signin 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>签到是系统管理应用（18170）的域能力，monitor 壳不装配本包；path 用本包
 * canonical 路由。路由 meta.title 是 i18n key（menu.signin.*），这里给中文默认标题，
 * 面板展示以本文件为准。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 签到管理的页面命令 */
export const signinCommands: PageCommandsConfig = {
  key: "signin",
  groupLabel: "签到管理",
  groupLabelKey: "pageCommands.signin.groupLabel",
  icon: "Calendar",
  matchPaths: ["/signin"],
  commands: [
    { id: "mine", title: "我的签到", titleKey: "pageCommands.signin.mine", path: "/signin/mine", icon: "Calendar" },
    { id: "manage", title: "签到管理", titleKey: "pageCommands.signin.manage", path: "/signin/manage", icon: "Calendar" },
  ],
};

export default signinCommands;
