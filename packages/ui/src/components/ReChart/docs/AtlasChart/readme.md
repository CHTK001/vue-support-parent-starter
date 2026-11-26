# AtlasChart 关系星图

通过 [ReChart](../../README.md) 的 `type="atlas"` 使用。
同类节点聚簇，权重决定大小，可查看关系并在图内缩放。

实时效果见模板应用 `/template/charts` 的关系星图。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartAtlasData } from '@repo/ui/re-charts'
const atlas: ReChartAtlasData = {
  groups: [{ key: 'core', label: '核心' }, { key: 'biz', label: '业务' }],
  nodes: [
    { id: 'admin', label: '管理核心', kind: 'core', weight: 90, state: 'active' },
    { id: 'editor', label: '内容管理', kind: 'biz', weight: 40 },
  ],
  edges: [{ from: 'admin', to: 'editor', label: '派生', dashed: true }],
}
</script>
<template><ReCharts type="atlas" :atlas="atlas" zoomable height="360px" /></template>
```

| 门面参数 | 默认值 | 说明 |
| --- | --- | --- |
| `atlas` | 无 | `{ nodes, edges?, groups?, note? }` |
| `zoomable` | `false` | 显示缩小、还原、放大控件，并启用图内滚轮缩放 |
| `height/theme` | `100% / light` | 尺寸与主题 |

| 数据字段 | 说明 |
| --- | --- |
| `nodes[].id/label` | 唯一键 / 主标题 |
| `detail/kind/weight` | 次标题 / 分组键 / 权重；缺省权重按组中位数 |
| `state` | `idle`（默认）/ `active` / `off` / `readonly` |
| `meta` | 角标字符串数组，最多展示一条 |
| `x/y` | 可选 0～100 相对坐标；否则自动布局 |
| `edges[].from/to/label/dashed/active` | 端点、文字、虚线、高亮 |
| `groups[].key/label` | 图例顺序和分组名；不传按 kind 首次出现顺序 |
| `note` | 图例下方说明 |

`select` 载荷 `{ type: 'atlas', id }`。选中仅改变视觉状态，不执行权限或业务操作。
内部组件使用 `data/height/theme/zoomable`，内部 select 只有 `{id}`，门面补上 type。
大量节点应由宿主先按业务接口进行筛选或分组，组件不请求更多数据。
