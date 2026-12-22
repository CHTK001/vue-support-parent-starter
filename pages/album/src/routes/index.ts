/**
 * @pages/album 的路由出口。
 *
 * <p>我的相册页：按日期分组展示本人照片，支持相册 / 标签筛选、
 * 关注管理（新建 / 上传 / 手动标签 / AI 标注）、删除。
 * 宿主把它作为可见入口挂进监控分组（同 @pages/speedtest 口径）。</p>
 */
import type { RouteConfigsTable } from "@repo/core";

/** 我的相册路由 */
export const albumRoutes: RouteConfigsTable[] = [
  {
    path: "/album",
    name: "Album",
    component: () => import("../views/AlbumView.vue"),
    meta: {
      title: "我的相册",
      icon: "Picture",
      showLink: true,
      keepAlive: true,
      isVisible: "1",
      rank: 18,
    },
  },
];
