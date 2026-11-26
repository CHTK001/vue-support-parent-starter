# ReEcharts 基础 ECharts 渲染器

只负责 ECharts option、主题、尺寸与实例生命周期。需要图类型分发、上下文或拓扑时使用
[ReChart](../ReChart/README.md)。现有 `@repo/ui/re-echarts` 入口保持可用。

实时示例见模板应用 `/template/charts`，不保存效果图文件。

```vue
<script setup lang="ts">
import ReEcharts from '@repo/ui/re-echarts'
import type { EChartsOption } from 'echarts'
const option: EChartsOption = {
  xAxis: { type: 'category', data: ['周一', '周二'] },
  yAxis: { type: 'value' },
  series: [{ type: 'bar', data: [120, 200] }],
}
</script>
<template><ReEcharts :option="option" height="280px" not-merge /></template>
```

| 参数 | 类型 | 默认值 / 说明 |
| --- | --- | --- |
| `option` | `EChartsOption` | 必填，完整配置 |
| `height/width` | `string` | `100% / 100%`，父级无高度时需显式给高度 |
| `theme` | `light \| dark` | `light`，变更后销毁旧实例并重建 |
| `autoResize` | `boolean` | `true`，ResizeObserver 和窗口 resize 时调整尺寸 |
| `notMerge` | `boolean` | `false`，setOption 是否覆盖旧配置 |

| 事件 | 载荷 |
| --- | --- |
| `ready` | `echarts.ECharts` 实例，注意与 ReCharts 的 `{engine,instance}` 不同 |
| `click/mouseover/mouseout` | `ECElementEvent` |
| `globalout` | 无参数，移出整个画布 |

模板 ref 暴露 `getInstance()` 和 `resize()`。无命名插槽。
组件深度监听 option 更新，卸载时释放实例、观察器和监听。
默认调色板从系统 CSS 变量获取；传入 option 中的 color/textStyle 可覆盖默认项。
Canvas 不支持直接读取 CSS var，自定义颜色应在页面主题工具中解析后传入。
改变 `theme` 需要由宿主同步，不能仅依赖 html.dark 自动切换 ECharts 内置主题。
