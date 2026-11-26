# RaceChart 动态竞速条形

通过 [ReChart](../../README.md) 的 `type="race"` 使用。
输入多帧数值快照，由 ECharts 的 realtimeSort 完成条长与排名动画。

实时效果见模板应用 `/template/charts` 的条形竞速。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartRaceData } from '@repo/ui/re-charts'
const race: ReChartRaceData = {
  title: '调用量', unit: ' 次',
  items: [{ id: 'a', label: '模型 A' }, { id: 'b', label: '模型 B' }],
  frames: [
    { label: '第一期', values: { a: 120, b: 80 } },
    { label: '第二期', values: { a: 130, b: 180 } },
  ],
}
</script>
<template><ReCharts type="race" :race="race" :race-autoplay="false" height="300px" /></template>
```

| 参数 / 字段 | 默认值 / 说明 |
| --- | --- |
| `race` | `{ items, frames, ... }`；items 和 frames 至少各一项 |
| `raceChrome/raceAutoplay` | `true/true`，自带头部与进度条 / 挂载自动播放 |
| `height/theme` | `100% / light` |
| `items[].id/label/color/detail` | 稳定键 / 名称 / 可选系统颜色令牌 / 悬停说明 |
| `frames[].label/values` | 帧名 / `Record<条目id, number>`，缺失条目值按 0 |
| `top` | `10`，显示前 N 名 |
| `duration/hold` | `900/300`，动画时长 / 帧末停留，单位毫秒 |
| `loop` | `true`，末帧后循环 |
| `title/unit/valueFormat` | 标题 / 单位后缀 / 数值格式化函数，默认千分位 |

事件 `select({ type: 'race', id, label, value })`。头部支持播放/暂停，少于两帧时按钮禁用。
不要逐帧重排 items，保持 id 稳定，由引擎进行排名换位。
减少动态效果时取消插值；自动播放仍由 `raceAutoplay` 控制。

内部 `RaceChart.vue` 参数为 `data/height/theme/chrome/autoplay`，内部 select 不带 type。
内部 ref 暴露 `getFrame()/seek(frame)/play()/pause()/isPlaying()`，**ReCharts 门面不透传这些方法**。
公共用法通过控制条交互；`raceChrome=false` 且暂停播放时应由宿主安排相应交互。
