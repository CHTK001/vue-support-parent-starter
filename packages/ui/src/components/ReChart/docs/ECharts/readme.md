# ECharts 图表面板

从 [ReChart](../../README.md) 使用。支持 `line/area/bar/pie/donut/radar/funnel/scatter/gauge/sankey/custom`。

实时效果见模板应用 `/template/charts` 的 ECharts 示例。

```vue
<script setup lang="ts">
import ReCharts from '@repo/ui/re-charts'
import type { EChartsOption } from 'echarts'
const option: EChartsOption = {
  xAxis: { type: 'category', data: ['周一', '周二', '周三'] },
  yAxis: { type: 'value' },
  series: [{ name: '调用量', type: 'bar', data: [120, 200, 150] }],
}
</script>
<template><ReCharts type="bar" :option="option" height="280px" not-merge /></template>
```

| 参数 | 类型 / 默认值 | 说明 |
| --- | --- | --- |
| `type` | `ReChartType` / `line` | 图表类型 |
| `engine` | `echarts` | 除桑基外，以上类型使用 ECharts |
| `option` | `EChartsOption` / 无 | 优先于简版系列；顶层浅合并默认骨架，嵌套轴、series 等整段覆盖 |
| `series` | `ChartSimpleSeries` / 无 | `{ name?, data, type?, ... }[]` |
| `values/name` | 数值数组 / 系列名称 | 未传 series 时建立单系列 |
| `categories` | `string[]` / 无 | 用于雷达指标和饼/漏斗自动命名；折线/柱状类目轴请在 option.xAxis.data 明确配置 |
| `sankey` | `{ nodes, links }` | 桑基专用；与 D3 共用契约 |
| `height/width` | `100%` | 传确定高度或为父容器设置高度 |
| `theme` | `light` | 宿主切暗色时传 `dark` |
| `autoResize/notMerge` | `true/false` | 自动 resize / 更新时替换旧 option |

简版配置适合饼、漏斗、雷达等已有默认结构的类型；精确控制类目、轴、标签、图例时使用完整 option。
`gauge/custom/heatmap` 请提供 option；散点数据用 `[x,y][]`。
`area` 的简版系列添加面积填充，完整 option 路径则按调用方配置。

```vue
<ReCharts type="sankey" :sankey="{
  nodes: [{ name: '入口' }, { name: '主通道' }],
  links: [{ source: '入口', target: '主通道', value: 12 }],
}" height="260px" />
```

事件 `ready({engine,instance})`、`click/mouseover/mouseout(ECElementEvent)`、`globalout()`。
模板 ref 可取 `getInstance()` 并手动 `resize()`。不需要聚合类型时也可直接使用
[ReEcharts](../../../ReEcharts/readme.md)，它是这一分支的底层渲染器。
颜色由系统 CSS 变量注入默认调色板；自定义 Canvas 色值应先解析令牌，不能直接把 CSS var 字符串交给 ECharts。
