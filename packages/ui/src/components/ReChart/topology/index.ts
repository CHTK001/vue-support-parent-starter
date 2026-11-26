/** 独立拓扑插件，复用 ReChart 的唯一拓扑实现，不依赖 AI 业务或 Vue Router。 */
import { defineThemeComponent } from '../../../theme'
import type { App } from 'vue'
const themed = defineThemeComponent('ReRouterTopology', {
  default: () => import('../TopologyChart.vue'),
  koi: () => import('../TopologyChart.vue'),
})
export const ReRouterTopology = themed.component
export const install = themed
export const routerTopologyPlugin = {
  install(app: App) {
    if (!app.component('ReRouterTopology')) app.component('ReRouterTopology', ReRouterTopology)
  },
}
export default ReRouterTopology
