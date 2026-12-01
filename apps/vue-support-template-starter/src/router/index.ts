/**
 * 文档站路由（hash）。
 *
 * <p>根路径是组件文档；专项展厅沿用页面自身的真实实现，全部按路由懒加载：
 * 可视化大屏来自 {@code @pages/bigscreen}（目录 {@code pages/screen}，含内置七屏、
 * SciFi 示例屏与自定义大屏），其余为模板应用自带的组件总览、分组示例、
 * 统一风格、设计对比、图表骨架、表格固定列验证与松鼠 SVG 动作。</p>
 *
 * <p>展厅清单 {@link showcaseLinks} 与路由表同源：文档侧栏、总览页与展厅顶部
 * 导航都读这一份，避免新增页面时只挂路由、没有入口。</p>
 */
import type { RouteRecordRaw } from 'vue-router'

/** 展厅入口：路径 + 导航文案 + 一句话说明（总览卡片与顶部导航共用）。 */
export interface ShowcaseLink {
  path: string
  label: string
  description: string
}

export const showcaseLinks: ShowcaseLink[] = [
  { path: '/overview', label: '组件总览', description: '全量组件统计与分组入口卡片。' },
  { path: '/gallery/basic', label: '分组示例', description: '按分组渲染真实组件，可继续切换基础、表单、数据、反馈、布局、图表与 AI 分组。' },
  { path: '/bigscreen', label: '可视化大屏', description: '内置七屏、SciFi 示例屏与自定义大屏，页内目录切换并支持全屏。' },
  { path: '/design', label: '组件设计对比', description: '五套设计方向的同屏对照，含明暗主题切换。' },
  { path: '/style', label: '组件统一样式', description: '弹窗、抽屉、表格、输入与加载状态的共享默认样式。' },
  { path: '/charts', label: '图表与骨架屏', description: '聚合图表、路由拓扑与主题骨架插画。' },
  { path: '/table-alignment', label: '表格固定列验证', description: 'ReTable 固定列、虚拟滚动与多行内容的布局核对。' },
  { path: '/squirrel', label: '松鼠 SVG 动作', description: '八帧奔跑动画、逐帧下载与拓扑搬运效果。' },
]

/** 展厅路由：组件一律懒加载，只有访问对应路径时才拉取重依赖（大屏、图表、Three）。 */
export const showcaseRoutes: RouteRecordRaw[] = [
  {
    path: '/overview',
    name: 'showcase-overview',
    component: () => import('../views/Overview.vue'),
    meta: { title: '组件总览', showcase: true },
  },
  {
    path: '/gallery/:groupKey',
    name: 'showcase-gallery',
    component: () => import('../views/Gallery.vue'),
    props: route => ({ groupKey: String(route.params.groupKey ?? '') }),
    meta: { title: '分组示例', showcase: true },
  },
  {
    path: '/bigscreen',
    name: 'showcase-bigscreen',
    component: () => import('@pages/bigscreen/src/components/BigScreenGallery.vue'),
    meta: { title: '可视化大屏', showcase: true },
  },
  {
    path: '/design',
    name: 'showcase-design',
    component: () => import('../previews/re-components/Exploration.vue'),
    meta: { title: '组件设计对比', showcase: true },
  },
  {
    path: '/style',
    name: 'showcase-style',
    component: () => import('../views/ComponentStyle.vue'),
    meta: { title: '组件统一样式', showcase: true },
  },
  {
    path: '/charts',
    name: 'showcase-charts',
    component: () => import('../views/Charts.vue'),
    meta: { title: '图表与骨架屏', showcase: true },
  },
  {
    path: '/table-alignment',
    name: 'showcase-table',
    component: () => import('../previews/re-components/TableAlignment.vue'),
    meta: { title: '表格固定列验证', showcase: true },
  },
  {
    path: '/squirrel',
    name: 'showcase-squirrel',
    component: () => import('../views/SquirrelMotion.vue'),
    meta: { title: '松鼠 SVG 动作', showcase: true },
  },
]

/** 完整路由表：组件文档为首页，展厅 + 登录页示例，未知路径回落文档。 */
export const docsRoutes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'component-docs',
    component: () => import('../views/docs/ReDocsPage.vue'),
    meta: { title: '组件文档' },
  },
  {
    path: '/login-demo',
    name: 'login-demo',
    component: () => import('../views/demo/LoginDemoPage.vue'),
    meta: { title: '登录页示例', showcase: true },
  },
  ...showcaseRoutes,
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export default docsRoutes
