/** 所有组件专项示例统一由模板应用承载，按路由加载。 */
import type { RouteConfigsTable } from '@repo/core'

export const componentPreviewRoutes: RouteConfigsTable[] = [
  {
    path: '/template/squirrel', name: 'TemplateSquirrelMotion',
    component: () => import('../views/SquirrelMotion.vue'),
    meta: { title: '松鼠 SVG 动作', icon: 'VideoPlay', showLink: true, rank: 1 },
  },
  {
    path: '/template/style', name: 'TemplateComponentStyle',
    component: () => import('../views/ComponentStyle.vue'),
    meta: { title: '组件统一样式', icon: 'MagicStick', showLink: true, rank: 9 },
  },
  {
    path: '/template/design', name: 'TemplateComponentDesign',
    component: () => import('../previews/re-components/Exploration.vue'),
    meta: { title: '组件设计对比', icon: 'Brush', showLink: true, rank: 10 },
  },
  {
    path: '/template/charts', name: 'TemplateCharts',
    component: () => import('../views/Charts.vue'),
    meta: { title: '图表与骨架屏', icon: 'DataAnalysis', showLink: true, rank: 11 },
  },
  {
    path: '/template/table-alignment', name: 'TemplateTableAlignment',
    component: () => import('../previews/re-components/TableAlignment.vue'),
    meta: { title: '表格固定列验证', icon: 'Grid', showLink: true, rank: 12 },
  },
  {
    path: '/template/docs', name: 'TemplateComponentDocs',
    component: () => import('../views/docs/ReDocsPage.vue'),
    meta: { title: '组件文档', icon: 'Document', showLink: true, rank: 0 },
  },
]
