/**
 * UI 组件模板应用路由树（router 模式，hash 路由由框架默认提供）。
 *
 * <p>一级即菜单：一条「组件总览」+ 七个组件分组页（与 {@link ./demos.ts} 的
 * demoGroups 一一对应）+ 可视化大屏展厅（{@code /bigscreen}）。菜单由
 * createContextApp 的 buildMenuFromRoutes
 * 从本表自动推导（meta.title 即菜单文案，showLink 控制是否进侧边栏），
 * 无需手动 registerStaticMenu。</p>
 */
import type { RouteConfigsTable } from "@repo/core";
import Overview from "../views/Overview.vue";
import Gallery from "../views/Gallery.vue";
import { demoGroups } from "../demos";
import { componentPreviewRoutes } from "./previews";
// 可视化大屏（@pages/bigscreen）：单叶子页 /bigscreen，页内目录 + 舞台切换；
// 自定义大屏在画廊内自注册（懒加载组件工厂，不拖累首屏）。
import { createBigScreenRoutes } from "@pages/bigscreen/src/routes";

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
  // 可视化大屏展厅（含自定义大屏）。模板应用无后端：内置屏为纯前端演示；
  // 自定义屏的布局保存 / SQL 取数接口不可达时，由页面自身降级为空态或错误占位，
  // 不影响其余演示（与本应用「无服务接入展示占位」的既有口径一致）。
  ...createBigScreenRoutes({ showLink: true, rank: 9 }),
  ...componentPreviewRoutes,
  {
    path: "/:pathMatch(.*)*",
    name: "TemplateFallback",
    redirect: "/template/docs",
    meta: { showLink: false },
  },
];

export default templateRoutes;
