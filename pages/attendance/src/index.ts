/**
 * @pages/attendance - Attendance shared package
 *
 * Provides:
 *   - AttMine.vue: User check-in page (today slots + location check + idempotent post)
 *   - AttManage.vue: Admin page (rules + weekly schedule + stats)
 *   - API: /attendance/checkin, /attendance/today, /attendance/rules,
 *          /attendance/schedules, /attendance/stats
 */
import { registerMenuViewModules, registerProfileMenuExtensions, registerProfileTabExtensions } from "@repo/core";
import { Clock } from "@element-plus/icons-vue";

registerMenuViewModules({
  "views/attendance/mine/index.vue": () => import("./views/AttMine.vue"),
  "views/attendance/manage/index.vue": () => import("./views/AttManage.vue"),
});

// 个人中心埋点：安装本包即在顶部账户菜单出现打卡快捷入口，点开个人中心「打卡」页签
registerProfileMenuExtensions({
  id: "attendance",
  label: "上下班打卡",
  icon: Clock,
  order: 20,
  source: "attendance",
  tip: "打开个人中心打卡页签",
  visible: (ctx) => ctx.loggedIn,
  target: { type: "tab", tabId: "attendance" },
});
registerProfileTabExtensions({
  id: "attendance",
  label: "打卡",
  icon: Clock,
  order: 20,
  source: "attendance",
  visible: (ctx) => ctx.loggedIn,
  loader: () => import("./views/AttMine.vue"),
});

export { attendanceRoutes, attendanceMenus } from "./routes";
export * from "./api/types";
export * from "./api/attendanceApi";
