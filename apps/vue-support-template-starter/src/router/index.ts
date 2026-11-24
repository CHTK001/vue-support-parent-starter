/**
 * UI 组件模板应用路由树（router 模式，hash 路由由框架默认提供）。
 *
 * <p>一级即菜单：一条「组件总览」+ 七个组件分组页（与 {@link ./demos.ts} 的
 * demoGroups 一一对应）。菜单由 createContextApp 的 buildMenuFromRoutes
 * 从本表自动推导（meta.title 即菜单文案，showLink 控制是否进侧边栏），
 * 无需手动 registerStaticMenu。</p>
 */
import type { RouteConfigsTable } from "@repo/core";
import Overview from "../views/Overview.vue";
import Gallery from "../views/Gallery.vue";
import { demoGroups } from "../demos";

/** 各分组在侧边栏里的图标（Element Plus 图标名，koi 菜单解析） */
const groupIcons: Record<string, string> = {
  basic: "Menu",
  form: "EditPen",
  data: "Histogram",
  feedback: "Bell",
  layout: "Grid",
  visual: "DataBoard",
  ai: "MagicStick",
};

export const templateRoutes: RouteConfigsTable[] = [
  {
    path: "/template/overview",
    name: "TemplateOverview",
    component: Overview,
    meta: { title: "组件总览", icon: "HomeFilled", showLink: true, rank: 1 },
  },
  ...demoGroups.map((group, index) => ({
    path: `/template/${group.key}`,
    name: `TemplateGroup-${group.key}`,
    component: Gallery,
    props: { groupKey: group.key },
    meta: {
      title: group.title,
      icon: groupIcons[group.key] ?? "Menu",
      showLink: true,
      rank: index + 2,
    },
  })),
  {
    path: "/:pathMatch(.*)*",
    name: "TemplateFallback",
    redirect: "/template/overview",
    meta: { showLink: false },
  },
];

export default templateRoutes;
