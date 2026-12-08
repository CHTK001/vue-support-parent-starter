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
import { registerMenuViewModules } from "@repo/core";

registerMenuViewModules({
  "views/signin/mine/index.vue": () => import("./views/SignInMine.vue"),
  "views/signin/manage/index.vue": () => import("./views/SignInManage.vue"),
});

export { signinRoutes, signinMenus } from "./routes";
export * from "./api/types";
export * from "./api/signinApi";