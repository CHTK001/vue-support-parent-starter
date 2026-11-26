# ContextModeIcon 上下文模式图标

由 `@repo/ui/re-charts` 命名导出，供页面自建画法切换按钮使用。
使用 currentColor 跟随按钮颜色，不依赖业务状态。

面积、点阵和水位图标的实时效果见模板应用 `/template/charts`。

```vue
<script setup lang="ts">
import { ContextModeIcon } from '@repo/ui/re-charts'
</script>
<template>
  <button type="button" aria-label="切换到点阵视图">
    <ContextModeIcon mode="dots" :size="18" />
  </button>
</template>
```

| 参数 | 类型 | 默认值 |
| --- | --- | --- |
| `mode` | `area \| dots \| grid \| gauge` | `area`；grid 是图标层的 dots 别名 |
| `size` | `number \| string` | `16`，SVG 宽高 |

无自定义事件、插槽和实例方法。SVG 本身 `aria-hidden=true`，
交互和可读标签由外层 button 提供。`ContextViewMode` 数据类型只有 area/dots/gauge，
不要把仅图标支持的 grid 传给上下文面板。
