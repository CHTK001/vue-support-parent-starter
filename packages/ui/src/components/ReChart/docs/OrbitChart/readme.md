# OrbitChart 覆盖率轨道

通过 [ReChart](../../README.md) 的 `type="orbit"` 使用。
每圈弧长表示一个维度的覆盖率，圆心可放对象名与说明。

实时效果见模板应用 `/template/charts` 的覆盖率轨道。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartOrbitData } from '@repo/ui/re-charts'
const orbit: ReChartOrbitData = {
  center: { label: '内容管理员', detail: '覆盖率' },
  rings: [
    { key: 'menu', label: '菜单', percent: 46, value: '42 / 91' },
    { key: 'data', label: '数据范围', percent: 75 },
  ],
  satellites: [{ id: 's1', label: '当前对象', ring: 'menu', angle: 30 }],
}
</script>
<template><ReCharts type="orbit" :orbit="orbit" height="360px" /></template>
```

| 参数 / 字段 | 默认值 / 约束 |
| --- | --- |
| `orbit` | `{ center, rings, satellites?, note? }`；无数据时显示空态 |
| `height` | `100%` |
| `center.label/detail/caption` | 对象名（必填）/ 次标题 / 补充标记 |
| `rings[].key/label/percent` | 唯一键 / 名称 / 百分比 0～100，按数组由内到外排列 |
| `rings[].color/value/detail` | 可选系统颜色令牌 / 显示读数 / 图例补充说明 |
| `satellites[].id/label` | 卫星唯一键 / 标注 |
| `satellites[].ring/angle/value` | 所属环 key（默认最外环）/ 从正上方顺时针角度 / 读数 |
| `note` | 图例说明 |

事件 `select({ type: 'orbit', id: ringKey })`，弧形支持回车与空格选择。
百分比由宿主提供；组件不推导真实权限覆盖率。
配色读取 koi 令牌，内部组件参数为 `data/height`，无独立 theme 参数。
