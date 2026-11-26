/** 模板应用的轻量预览入口，与主应用复用相同的专项路由和页面。 */
import { createApp, h } from 'vue'
import ElementPlus from 'element-plus'
import { createRouter, createWebHashHistory, RouterLink, RouterView, type RouteRecordRaw } from 'vue-router'
import { componentPreviewRoutes } from '../router/previews'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '../../../../packages/theme/src/styles/tokens.css'
import './preview.css'

const router = createRouter({ history: createWebHashHistory(), routes: [
  ...componentPreviewRoutes as RouteRecordRaw[],
  { path: '/:pathMatch(.*)*', redirect: '/template/docs' },
] })
const app = createApp({
  render: () => h('div', { class: 'template-preview' }, [
    h('nav', { class: 'template-preview-nav', 'aria-label': '组件预览导航' }, componentPreviewRoutes.map(route =>
      h(RouterLink, { to: route.path }, () => route.meta?.title))),
    h(RouterView),
  ]),
})
app.use(ElementPlus).use(router).mount('#app')
await router.isReady()
requestAnimationFrame(() => requestAnimationFrame(() => {
  const host = window as Window & { hideAppLoader?: () => void }
  host.hideAppLoader?.()
}))
