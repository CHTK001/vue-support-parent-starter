# TopologyChart 链路拓扑

通过 [ReChart](../../README.md) 的 `type="topology"` 使用。
支持按列分组、供应商下级节点、状态、品牌插槽和活动线路动画。

实时效果见模板应用 `/template/charts` 的分组链路拓扑。

```vue
<script setup lang="ts">
import ReChart, { type ReChartTopologyData } from '@repo/ui/re-chart'
const topology: ReChartTopologyData = {
  nodes: [
    { id: 'client', label: '客户端', kind: '入口', status: 'active' },
    { id: 'router', label: '路由组', kind: '路由', badge: '额度优先' },
    { id: 'provider', label: '供应商', kind: '上游', statusText: '可用',
      children: [{ id: 'model', label: '模型 A' }], collapsed: false },
  ],
  edges: [
    { from: 'client', to: 'router', active: true },
    { from: 'router', to: 'provider', active: true, label: '回答中' },
  ],
}
</script>
<template>
  <ReChart type="topology" :topology="topology" :topology-motion="{ enabled: true, duration: 7 }" height="360px">
    <template #topology-icon="{ node }"><span aria-hidden="true">{{ node.label.slice(0, 1) }}</span></template>
    <template #topology-node-footer="{ node }"><small>{{ node.statusText }}</small></template>
  </ReChart>
</template>
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `topology` | 无 | `{ nodes: TopologyNode[], edges: TopologyEdge[] }` |
| `height` | `100%` | 拓扑高度 |
| `theme` | `light` | 主题标记；配色使用系统令牌 |
| `topologyMotion` | 开启，7秒，物件1.8倍 | `enabled/duration/courierScale/packetScale/runDuration`，详见 [松鼠配置](../../topology/readme.md) |
| `topologyLayout` | 自动分列 | `columns: [{ key, label }]` 自定义列序与标题；组内始终纵向单列排列 |

| 字段 | 说明 |
| --- | --- |
| `nodes[].id/label` | 必填、全图唯一 id / 名称；子节点 id 同样唯一 |
| `detail/kind/meta` | 次标题 / 同 kind 放同一列 / 最多展示两条角标 |
| `status` | `idle`（默认）/ `active` / `limited` / `offline` |
| `children/collapsed` | 下级节点 / 初始收起状态；展开状态由组件管理 |
| `badge/statusText` | 策略标签 / 状态说明 |
| `color` | 节点与搬运数据包颜色，例如 `var(--chart-context-tool)`；缺省按 kind 分配系统配色 |
| `edges[].from/to` | 端点 id；可引用顶层或任意层子节点；隐藏端点投影到最近可见祖先 |
| `edges[].active/status/label` | 活动线路开关 / 状态 / 连线文字 |

通过项目已有 `await installUi(app, { components: ['ReChart'] })` 注册，或按上例局部导入。这是图表组件能力，与 Vue Router 的路由插件无耦合。
需要独立拓扑插件时，使用 `import { routerTopologyPlugin } from '@repo/ui/re-chart'; app.use(routerTopologyPlugin)`，然后写 `<ReRouterTopology :data="topology" :motion="{ duration: 7 }" />`。
也可用 `await installUi(app, { components: ['ReRouterTopology'] })`，或直接局部导入 `ReRouterTopology`。插件与 ReChart 的 topology 分支共享唯一 `TopologyChart.vue` 实现。
独立组件使用 `data/motion`，插槽无 `topology-` 前缀（`node-icon` 替代 `topology-icon`），其余作用域完全一致。
多个入口只需在 nodes 提供多个 client 节点，各自通过 edges 指向同一 gateway；每条边独立实测路径、使用独立端口与搬运相位。节点 `color` 可分别指定。
`ReCharts` 仅为同一实现的兼容别名；源码只保留 `ReChart` 目录。

| 门面插槽 | 作用域 | 用途 |
| --- | --- | --- |
| `topology-icon` | `{ node }` | 品牌或节点图标（兼容原契约） |
| `topology-header` / `topology-footer` | `{ data, expandAll, collapseAll }` | 头尾与批量展开收起操作 |
| `topology-legend` | `{ data }` | 图例 |
| `topology-empty` | 无 | 空态 |
| `topology-column-title` | `{ column }` | 分组标题（key / label / nodes） |
| `topology-node` | `{ node, collapsed, toggle }` | 节点头部；自定义时自行调用 toggle，children 继续由组件管理 |
| `topology-child` | `{ node, parent }` | 组内子节点 |
| `topology-node-footer` | `{ node }` | 节点附加内容 |
| `topology-edge` | `{ wire, edge, source, target }` | SVG 连线（path）；wire 包含 d、mx、my 坐标 |
| `topology-edge-label` | `{ wire, edge }` | SVG text 内部文案 / tspan；需提供 edge.label |
| `topology-courier` | `{ source, target, edge, scale, runDuration }` | SVG 搬运形象，原点在身体中心，面朝 +X；翻转、整体缩放、往返由组件管理 |
| `topology-packet` | `{ direction, color, source, target, edge, scale }` | SVG 数据包，以 x=27,y=-1.5 嘴部锚点缩放，默认1.8倍；direction 为 outbound / return |

SVG 插槽必须返回 SVG 图元；HTML 插槽用于节点与头尾。节点插槽改变大小后连线由 ResizeObserver 重新实测。

只有 `edge.active=true` 的线路显示松鼠；仅节点 status=active 不会自动开启线路动画。
周期：0–40% 搬来源色到目标，40–50% 停靠吐出，50–90% 搬目标色返回，90–100% 吐出再出发。
这只是活动线路的装饰演示，不表示真实请求完成或后端响应事件。
默认松鼠按棕松鼠参考图重绘，使用 8 帧独立 SVG 姿态奔跑，停靠切换叼取和吐出动作。源码和 12 个独立动作 SVG 见 [动作资源](../../topology/squirrel/readme.md)，预览见 template `/template/squirrel`。
展开收起按钮自带 `aria-expanded/aria-controls`，支持 Enter 和空格。分组无外框，子节点以独立卡片纵向排列，连线从侧边直接接入；端口按对端垂直位置排列。收起后边转接分组标题，展开后恢复子节点，组内边在收起时隐藏。
独立插件可通过 `v-model:collapsed-ids` 受控折叠，并监听 `collapse-change({ node, collapsed })`；门面 ReChart 通过头尾插槽批量操作，需外部控制时使用同实现的 ReRouterTopology。详见 [插件契约](../../topology/readme.md)。
窄屏在组件内部横向滚动，SVG 与节点处于同一坐标系。
系统减少动态效果时隐藏搬运并停用流线；离屏、页签隐藏时暂停。组件不请求供应商 API、不自行选择活动线路。

内部 `TopologyChart.vue` 接收 `data/height/theme/motion/layout/collapsedIds`；门面去掉 `topology-` 前缀映射，`topology-icon` 映射 `node-icon`。

```text
调用方（蓝） ── 松鼠叼蓝包 → 吐出 ── 路由（橙）
             ← 叼橙包返回 ←
```
