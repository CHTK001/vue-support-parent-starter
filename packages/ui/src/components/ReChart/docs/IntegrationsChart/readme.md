# IntegrationsChart 集成环

通过 [ReChart](../../README.md) 的 `type="integrations"` 使用。
中心是脉冲渐变核心，内外两圈图标反向自转；悬停或选中某一项时以虚线辐条连向中心，标题切换为该条目。

实时效果见模板应用 `/template/charts` 的集成环。

```vue
<script setup lang="ts">
import ReCharts, { type ReChartIntegrationsData } from '@repo/ui/re-charts'
const integrations: ReChartIntegrationsData = {
  center: { label: '一键连接 40+ 工具', detail: '选中任一工具查看连接示意', caption: '集成生态' },
  rings: [
    { key: 'inner', items: [{ id: 'slack', label: 'Slack', icon: 'logos:slack-icon' }, { id: 'github', label: 'GitHub', icon: 'logos:github-icon' }] },
    { key: 'outer', items: [{ id: 'figma', label: 'Figma', icon: 'logos:figma' }, { id: 'notion', label: 'Notion', icon: 'logos:notion-icon' }] },
  ],
  note: '图标名取自 Iconify 图标集；缺省时以名称首字占位。',
}
</script>
<template><ReCharts type="integrations" :integrations="integrations" height="340px" /></template>
```

| 参数 / 字段 | 默认值 / 约束 |
| --- | --- |
| `integrations` | `{ center, rings, note? }`；无数据时显示空态 |
| `height` | `100%` |
| `center.label/detail/caption` | 中心主文案 / 副文案 / 顶部角标；选中条目后主副文案改为该条目 |
| `rings[]` | 第一个为内圈、第二个为外圈，按数组顺序；超过两圈只渲染前两圈 |
| `rings[].key` | 环标识，缺省按圈序生成 |
| `rings[].items[]` | 环内条目，按顺序等分角度落位，外圈自动错开半格 |
| `items[].id/label` | 条目唯一键（事件以此为准）/ 名称 |
| `items[].icon` | Iconify 图标名；缺省时以名称首字占位，不留空图标槽 |
| `items[].caption/color` | 条目副文案 / 强调色（koi 令牌或 CSS 色值），缺省按环序分色 |
| `note` | 底部说明文案 |

事件 `select({ type: 'integrations', id })`，再次点击同一项取消选中。
选中时两圈旋转暂停（`is-hold`），悬停时临时暂停（`is-tracking`）。
`prefers-reduced-motion: reduce` 下两圈自转与中心脉冲停止，悬停高亮与辐条保留。
配色读取 koi 令牌，内部组件参数为 `data/height`，无独立 theme 参数。
