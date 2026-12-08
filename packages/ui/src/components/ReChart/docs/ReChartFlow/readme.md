# ReChartFlow 树形流线图

通过 [ReChart](../../README.md) 的 `type="flow"` 使用。
树形节点带读数、进度和涨跌标记，底层固定为 G6，不受 engine 参数影响。

视觉上每张卡片是 12px 圆角 + 左侧状态磁贴 + 右下涨跌胶囊 + 底部圆角进度条，
颜色全部在绘制时从 koi 令牌（`--bg-container` / `--border-subtle` / `--status-*`）解析；
画布底色是点阵纸 + 顶部主色柔光。

实时效果见模板应用 `/template/charts` 的 G6 树形流线图。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartFlowNode } from '@repo/ui/re-charts'
const tree: ReChartFlowNode = {
  id: 'root', name: '预算中心', label: '100000', currency: '元', rate: 0.7,
  children: [
    { id: 'dev', name: '研发', label: '60000', rate: 0.6 },
    { id: 'ops', name: '运营', label: '40000', rate: 0.4 },
  ],
}
</script>
<template><ReCharts type="flow" :data="tree" :indent="280" :collapse-depth="2" height="360px" /></template>
```

| 参数 / 节点字段 | 默认值 / 说明 |
| --- | --- |
| `data` | 根节点或 `{ root: 根节点 }`；纯树，不能含循环引用 |
| `height/width` | `100% / 100%` |
| `indent/collapseDepth` | `300 / 2`，层级缩进像素 / 初始折叠深度 |
| `id/name` | 唯一 id / 名称（必填） |
| `label/currency` | 显示读数 / 单位 |
| `variableValue/variableUp` | 涨跌比例 / 上涨标记，值以比例表示 |
| `status` | 内部状态配色键 `B/R/Y/G/DI` |
| `color` | 可选背景色；Canvas 自定义色请传解析后的系统令牌值 |
| `rate` | 进度比例 0～1 |
| `children` | 子节点数组，id 全树唯一 |

支持画布缩放、拖动及节点展开交互；`#loading/#error` 与 D3 异步分支一致。
门面目前不转发 G6 ready 或节点事件。内部 `ReChartFlow.vue` 单独支持
`zoom=true/drag=true` 和 `ready(instance)`，当前门面只透传 data/尺寸/缩进/折叠深度。
不要把权限、额度或资金合计规则写到此组件；读数由后端契约或上游快照提供。
