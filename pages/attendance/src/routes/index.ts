/**
 * Attendance routes and menus (@pages/attendance)
 */
import type { RouteConfigsTable } from "@repo/core";
import type { StaticMenuItem } from "@repo/pinia";

export const attendanceRoutes: RouteConfigsTable[] = [
  {
    path: "/attendance/mine",
    name: "AttMine",
    component: () => import("../views/AttMine.vue"),
    meta: {
      title: "menu.attendance.mine.name",
      icon: "Calendar",
      showLink: true,
      keepAlive: true,
    },
  },
  {
    path: "/attendance/manage",
    name: "AttManage",
    component: () => import("../views/AttManage.vue"),
    meta: {
      title: "menu.attendance.manage.name",
      icon: "DataLine",
      showLink: true,
      keepAlive: true,
    },
  },
];

export const attendanceMenus: StaticMenuItem[] = [
  {
    path: "/attendance",
    name: "Attendance",
    redirect: "/attendance/mine",
    meta: { title: "menu.attendance.auth", icon: "Calendar", isVisible: "1" },
    children: [
      {
        path: "/attendance/mine",
        name: "AttMine",
        meta: { title: "menu.attendance.mine.name", icon: "Calendar", isVisible: "1" },
      },
      {
        path: "/attendance/manage",
        name: "AttManage",
        meta: { title: "menu.attendance.manage.name", icon: "DataLine", isVisible: "1" },
      },
    ],
  },
];
