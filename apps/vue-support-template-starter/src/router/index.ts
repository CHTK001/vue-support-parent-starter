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
  { path: '/request-console', label: '请求调试台', description: '代码页签与请求配置联动，真实发送 HTTP 请求并回显状态码、耗时与响应体。' },
  { path: '/design', label: '组件设计对比', description: '五套设计方向的同屏对照，含明暗主题切换。' },
  { path: '/style', label: '组件统一样式', description: '弹窗、抽屉、表格、输入与加载状态的共享默认样式。' },
  { path: '/charts', label: '图表与骨架屏', description: '聚合图表、路由拓扑与主题骨架插画。' },
  { path: '/three-models', label: '2.5D 模型库', description: '流程节点模型与 SCADA 设备模型的 three.js 模型墙，明暗主题共用一套几何。' },
  { path: '/scada-25d', label: '2.5D 换热站组态', description: '设备模型 + 折线管路 + 跟随投影的读数牌，演示组态场景的排版与状态表达。' },
  { path: '/table-alignment', label: '表格固定列验证', description: 'ReTable 固定列、虚拟滚动与多行内容的布局核对。' },
  { path: '/re-table-lab', label: '表格能力验收', description: '远程分页、刷新动画、选择、批量操作与弹窗的真实组件示例。' },
  { path: '/re-tags-anim-lab', label: 'ReTags 切换动画验收', description: 'ReTags stack/idea 切换过渡临时台（验完删除）。' },
  { path: '/re-remote-select-lab', label: '远程组件验收', description: '选择器、搜索、过滤与树的异步加载和刷新示例。' },
  { path: '/re-relation-graph-lab', label: '关系图能力验收', description: '节点、边、布局、交互与动态增删的关系图场景。' },
  { path: '/re-layout-lab', label: '工作区版式验收', description: 'ReLayout 资源管理器、折叠大纲、页签、编辑区与状态栏的真实版式。' },
  { path: '/squirrel', label: '松鼠 SVG 动作', description: '八帧奔跑动画、逐帧下载与拓扑搬运效果。' },
  { path: '/generator/ssh', label: 'SSH 密钥生成器', description: '浏览器本地生成 Ed25519/RSA 密钥对、本机命令、SSH 配置构建与平台指南，私钥不出浏览器。' },
  { path: '/re-svg-preview-lab', label: 'SVG 沙箱预览', description: 'ReSvgPreview 的真实挂载：样本切换、沙箱开关、生成中/错误/源码/明暗态逐控件验收。' },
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
    path: '/request-console',
    name: 'showcase-request-console',
    component: () => import('../views/RequestConsole.vue'),
    meta: { title: '请求调试台', showcase: true },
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
    path: '/three-models',
    name: 'showcase-three-models',
    component: () => import('../views/ThreeModelsGallery.vue'),
    meta: { title: '2.5D 模型库', showcase: true },
  },
  {
    path: '/scada-25d',
    name: 'showcase-scada-25d',
    component: () => import('../views/HeatStationView.vue'),
    meta: { title: '2.5D 换热站组态', showcase: true },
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
  {
    path: '/re-tags-anim-lab',
    name: 'showcase-tags-anim-lab',
    component: () => import('../views/labs/ReTagsAnimLab.vue'),
    meta: { title: 'ReTags 切换动画验收', showcase: true },
  },
  {
    path: '/re-table-lab',
    name: 'showcase-table-lab',
    // 真实实现位于 monitor 页面包；文档站复用同一份源码（不复制第二份）。
    component: () => import('@pages/monitor/src/views/ReTableLab.vue'),
    meta: { title: '表格能力验收', showcase: true },
  },
  {
    path: '/re-remote-select-lab',
    name: 'showcase-remote-select-lab',
    component: () => import('@pages/monitor/src/views/ReRemoteSelectLab.vue'),
    meta: { title: '远程组件验收', showcase: true },
  },
  {
    path: '/re-relation-graph-lab',
    name: 'showcase-relation-graph-lab',
    component: () => import('@pages/monitor/src/views/ReRelationGraphLab.vue'),
    meta: { title: '关系图能力验收', showcase: true },
  },
  {
    path: '/re-layout-lab',
    name: 'showcase-re-layout-lab',
    component: () => import('../views/labs/ReLayoutLab.vue'),
    meta: { title: '工作区版式验收', showcase: true },
  },
  {
    // SSH 密钥生成器（@pages/generator）：真实实现在此，文档站只挂路由（R4）。
    path: '/generator/ssh',
    name: 'showcase-ssh-generator',
    component: () => import('@pages/generator/src/views/GeneratorCatalogView.vue'),
    meta: { title: 'SSH 密钥生成器', showcase: true },
  },
  {
    path: '/re-svg-preview-lab',
    name: 'showcase-re-svg-preview-lab',
    component: () => import('../views/labs/ReSvgPreviewLab.vue'),
    meta: { title: 'SVG 沙箱预览验收', showcase: true },
  },
  {
    path: '/input-ghost-readonly-lab',
    name: 'showcase-input-ghost-readonly-lab',
    component: () => import('../views/labs/InputGhostReadonlyLab.vue'),
    meta: { title: '输入框补全提示只读验收', showcase: true },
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
    // 登录示例是整屏页面，自带「返回组件文档」按钮；不挂展厅导航，避免整屏布局多出一条顶栏。
    meta: { title: '登录页示例' },
  },
  ...showcaseRoutes,
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export default docsRoutes
