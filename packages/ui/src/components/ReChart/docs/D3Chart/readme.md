# D3Chart SVG 桑基图

通过 [ReChart](../../README.md) 的 `type="sankey" engine="d3"` 使用。
SVG 带宽表示流量；D3 模块按需异步加载。

实时效果见模板应用 `/template/charts` 的 D3 桑基图。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartSankeyData } from '@repo/ui/re-charts'
const sankey: ReChartSankeyData = {
  nodes: [{ name: '入口' }, { name: '主通道' }, { name: '备用通道' }],
  links: [
    { source: '入口', target: '主通道', value: 12 },
    { source: '入口', target: '备用通道', value: 5 },
  ],
}
</script>
<template>
  <ReCharts type="sankey" engine="d3" :sankey="sankey" height="280px">
    <template #loading>正在加载图表…</template>
    <template #error="{ retry }"><button type="button" @click="retry">重新加载</button></template>
  </ReCharts>
</template>
```

| 参数 | 默认值 / 说明 |
| --- | --- |
| `sankey` | `{ nodes: { name: string }[], links: { source, target, value }[] }` |
| `height/width` | `100% / 100%`，保证容器尺寸确定 |
| `theme` | `light`，可传 `dark` |
| `minHeight` | 门面异步容器默认 `auto` |

节点 name 全图唯一。source/target 可用名称或节点下标，value 为非负流量。
输入需为无环图，禁止自环；组件不修正业务流量或拆解循环依赖。
无数据时显示空态，容器变化自动重绘。默认调色板与 ECharts 共用系统主题来源。
门面的 `click/mouseover/ready` 只转发普通 ECharts 分支，当前不转发 D3 事件。

内部 `D3Chart.vue` 还接收 `emptyText`（默认“暂无数据（d3 引擎需传入 sankey 数据）”），
内部发出 `ready(instance)`；这两项不是当前 ReCharts 门面的公开透传项。
