# MatrixChart 强度矩阵

通过 [ReChart](../../README.md) 的 `type="matrix"` 使用。
显示行列交叉处的分档强度，`null` 使用斜纹表示不适用。

实时效果见模板应用 `/template/charts` 的强度矩阵。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartMatrixData } from '@repo/ui/re-charts'
const matrix: ReChartMatrixData = {
  rows: [{ key: 'editor', label: '编辑' }, { key: 'reader', label: '查看' }],
  columns: [{ key: 'content', label: '内容' }, { key: 'audit', label: '审计' }],
  values: [[4, 2], [1, null]], levels: 4,
  activeColumn: 'content', cornerLabel: '能力域',
}
</script>
<template><ReCharts type="matrix" :matrix="matrix" height="260px" /></template>
```

| 参数 / 字段 | 默认值 / 说明 |
| --- | --- |
| `matrix` | `{ rows, columns, values, levels?, activeColumn?, activeRow?, cornerLabel?, note? }` |
| `height` | `100%` |
| `rows/columns` | `{ key, label, detail? }[]`；两轴至少各一项，key 在各轴唯一 |
| `values` | `(number \| null)[][]`；`values[行下标][列下标]`，保持与轴顺序一致 |
| `levels` | `4`，限制在 1～8；有效强度 0～levels |
| `activeColumn/activeRow` | 高亮的轴 key |
| `cornerLabel` | `能力域` |
| `note` | 图例说明 |

事件 `select` 含 `type: 'matrix'`；点行头带 `rowKey`，点列头带 `columnKey`，点单元格同时带两者。
高亮由宿主写回数据字段，不自动提交业务修改。窄容器可横向滚动。
内部组件参数为 `data/height`，内部事件不带 type。颜色分档使用系统令牌。
