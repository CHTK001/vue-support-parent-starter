# Heatmap 热力图

从 [ReChart](../../README.md) 入口使用，两种数据互斥选择。

分类点阵和数值热力图均可在模板应用 `/template/charts` 实时查看。

## 分类点阵

```vue
<script setup lang="ts">
import ReCharts, { type ReChartContextData } from '@repo/ui/re-charts'
const snapshot: ReChartContextData = {
  used: 6000, total: 10000,
  slices: [
    { key: 'prompt', label: '提示词', tokens: 2000, kind: 'prompt' },
    { key: 'file', label: '文件', tokens: 4000, kind: 'file' },
  ],
}
</script>
<template><ReCharts type="heatmap" :context-window="snapshot" height="300px" /></template>
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `contextWindow` | 无 | `{ used, total, slices, source? }`，完整字段见上下文组件文档 |
| `contextChrome` | `true` | 自带头部、统计与图例 |
| `contextClickToExpand` | `true` | 点击显示切片清单 |
| `height` | `100%` | 建议传固定高度 |

`type="heatmap"` 收到有效 `contextWindow` 后固定采用 `dots`；
默认色为提示词紫、工具蓝、技能灰、记忆橙、文件绿、结果深橙、会话靛蓝、剩余中性灰。
色值由 koi 令牌统一管理，传 `slices[].color` 可覆盖。事件 `context-click` 载荷为切片。
点阵是占比的离散近似，精确 token 以读数和明细为准。

## 数值热力图

```vue
<script setup lang="ts">
import ReCharts from '@repo/ui/re-charts'
import type { EChartsOption } from 'echarts'
const option: EChartsOption = {
  tooltip: {},
  xAxis: { type: 'category', data: ['周一', '周二'] },
  yAxis: { type: 'category', data: ['早间', '晚间'] },
  visualMap: { min: 0, max: 10 },
  series: [{ type: 'heatmap', data: [[0, 0, 3], [1, 0, 8], [0, 1, 6], [1, 1, 2]] }],
}
</script>
<template><ReCharts type="heatmap" :option="option" height="260px" not-merge /></template>
```

此路径只传 `option`，不要再传 `contextWindow`。数据项是 `[x下标, y下标, 数值]`。
事件为 ECharts 的 `click/mouseover/mouseout/globalout/ready`，支持 `notMerge`。
在 `views` 中使用数值热力图时放进 `options.option`。数值色阶取决于 `visualMap` 配置，
与上方上下文分类色不同。
