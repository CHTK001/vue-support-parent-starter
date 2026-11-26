# ContextWindowChart 上下文窗口

通过 [ReChart](../../README.md) 的 `type="context"` 使用。
面积表示 token 占比，右侧斜纹表示剩余空间；同一份快照可切换点阵和水位。

实时效果见模板应用 `/template/charts`，支持面积、点阵和水位切换。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReCharts, { type ContextViewMode, type ReChartContextData } from '@repo/ui/re-charts'
const mode = ref<ContextViewMode>('area')
const snapshot: ReChartContextData = {
  used: 6000, total: 10000,
  source: { name: '当前会话', group: '研发', status: '实时' },
  slices: [{ key: 'history', label: '会话内容', tokens: 6000, kind: 'history' }],
}
</script>
<template>
  <ReCharts type="context" :context-window="snapshot" :context-mode="mode"
    height="320px" @context-mode-change="mode = $event" />
</template>
```

| 门面参数 | 默认值 | 说明 |
| --- | --- | --- |
| `contextWindow` | 无 | `{ used: number, total: number, slices: ContextSlice[], source? }` |
| `contextMode` | `area` | `area / dots / gauge` |
| `contextChrome` | `true` | 自带头部、统计、图例；外层已有标题时可关闭 |
| `contextClickToExpand` | `true` | 点击切片显示完整明细；关闭后不派发切片点击 |
| `height` | `100%` | 面板高度 |

| 快照字段 | 说明 |
| --- | --- |
| `used` / `total` | 已用 / 总 token；宿主提供同一口径，total 应大于零 |
| `slices[].key` / `label` / `tokens` | 稳定唯一键、显示名、非负 token 数 |
| `slices[].kind` | `prompt/tool/skill/memory/file/image/result/history/turn/free/other` |
| `slices[].color` | 可选系统颜色令牌，如 `var(--chart-context-file)`，优先于 kind |
| `source.name/group/status` | 可选来源名、分组与状态；status 为“实时”时显示实时标记 |

未显式提供 free 切片时根据 `total - used` 补出；组件仅做展示归一，不更改业务额度。
`context-mode-change(mode)` 通知切换，`context-click(slice)` 通知切片点击。
空快照显示空态，异步到达后自动测量并渲染。

直接维护内部组件时，`data/mode/chrome/clickToExpand` 分别对应门面的
`contextWindow/contextMode/contextChrome/contextClickToExpand`；内部事件名为
`mode-change/context-click`。业务页面统一从 ReCharts 使用。
