/**
 * @pages/attendance - Attendance shared package
 *
 * Provides:
 *   - AttMine.vue: User check-in page (today slots + location check + idempotent post)
 *   - AttManage.vue: Admin page (rules + weekly schedule + stats)
 *   - API: /attendance/checkin, /attendance/today, /attendance/rules,
 *          /attendance/schedules, /attendance/stats
 */
import { registerMenuViewModules } from "@repo/core";

registerMenuViewModules({
  "views/attendance/mine/index.vue": () => import("./views/AttMine.vue"),
  "views/attendance/manage/index.vue": () => import("./views/AttManage.vue"),
});

export { attendanceRoutes, attendanceMenus } from "./routes";
export * from "./api/types";
export * from "./api/attendanceApi";
