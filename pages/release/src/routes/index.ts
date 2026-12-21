import type { RouteConfigsTable } from "@repo/core";

export interface ReleaseRoutesOptions {
  activeMenu?: string;
}

export function createReleaseRoutes(options: ReleaseRoutesOptions = {}): RouteConfigsTable[] {
  const activeMenu = options.activeMenu || "/release";
  return [
    {
      path: "/grp-release",
      name: "GroupRelease",
      meta: { title: "发布管理", icon: "Promotion", showLink: true },
      children: [
        {
          path: "/release",
          name: "Release",
          component: () => import("../views/release/ReleaseView.vue"),
          meta: { title: "发布管理", icon: "Box", showLink: true },
        },
        {
          path: "/host-files",
          name: "ReleaseHostFiles",
          component: () => import("../views/release/HostFilesView.vue"),
          meta: { title: "主机文件", icon: "FolderOpened", showLink: true },
        },
      ],
    },
    {
      path: "/projects",
      name: "Projects",
      component: () => import("../views/release/ProjectsView.vue"),
      meta: { title: "项目管理", icon: "Folder", showLink: false, activeMenu },
    },
  ];
}
