/**
 * @pages/tenant 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>租户域是系统管理应用（18170）的域能力，monitor 壳不装配本包；
 * /manage/tenant 前缀覆盖 service / subscription 两个子页。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 租户管理的页面命令 */
export const tenantCommands: PageCommandsConfig = {
  key: "tenant",
  groupLabel: "租户管理",
  icon: "OfficeBuilding",
  matchPaths: ["/manage/tenant"],
  commands: [
    { id: "tenant", title: "租户管理", path: "/manage/tenant", icon: "OfficeBuilding" },
    { id: "service", title: "服务管理", path: "/manage/tenant/service", icon: "Menu" },
    { id: "subscription", title: "租户订阅", path: "/manage/tenant/subscription", icon: "Ticket" },
  ],
};

export default tenantCommands;
