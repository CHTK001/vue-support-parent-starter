/**
 * @pages/signin - Sign-in shared package
 *
 * Provides:
 *   - SignInMine.vue: User sign-in page (calendar grid + streak + points + XP level card + socket push)
 *   - SignInManage.vue: Admin page (user summary + XP/level settings + sign-in XP rules)
 *   - ReSignInLevelCard.vue: Level card (level, XP progress, level-up feedback, check-in action)
 *   - API: /signin/do, /signin/today, /signin/calendar, /signin/stats,
 *          /signin/level/{userId}, /signin/users/page,
 *          /signin/level-config, /signin/points-rules
 *   - Socket: signin:done event listener
 */
import { registerMenuViewModules, registerProfileMenuExtensions, registerProfileTabExtensions } from "@repo/core";
import { Calendar } from "@element-plus/icons-vue";

registerMenuViewModules({
  "views/signin/mine/index.vue": () => import("./views/SignInMine.vue"),
  "views/signin/manage/index.vue": () => import("./views/SignInManage.vue"),
});

// 个人中心埋点：安装本包即在顶部账户菜单出现签到快捷入口，点开个人中心「签到」页签
registerProfileMenuExtensions({
  id: "signin",
  label: "每日签到",
  icon: Calendar,
  order: 10,
  source: "signin",
  tip: "打开个人中心签到页签",
  visible: (ctx) => ctx.loggedIn,
  target: { type: "tab", tabId: "signin" },
});
registerProfileTabExtensions({
  id: "signin",
  label: "签到",
  icon: Calendar,
  order: 10,
  source: "signin",
  visible: (ctx) => ctx.loggedIn,
  loader: () => import("./views/SignInMine.vue"),
});

export { signinRoutes, signinMenus } from "./routes";
// 顶栏签到入口（安装期注册）：宿主调用 installSigninHeader(registerHeaderItem) 即可挂到 header 槽位
export { createSigninHeaderItem, installSigninHeader } from "./header/install";
export type { HeaderItemRegister, SigninHeaderItemDef } from "./header/install";
export * from "./api/types";
export * from "./api/signinApi";