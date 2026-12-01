# ReTags

图标标签组的默认外观为 28 × 28 的中性圆角方块、14px 图标、1px 细边框。静止时相邻方块重叠 10px，鼠标经过整组或键盘聚焦任一项后，以 4px 间距展开；移出且焦点离开后收起。减少动态效果偏好会关闭过渡。颜色、圆角和缓动均来自 koi 主题令牌。

```vue
<script setup lang="ts">
import ReTags, { type ReTagsIconItem } from "@repo/ui/re-tags";

const items: ReTagsIconItem[] = [
  { name: "wallet", label: "钱包支付", title: "钱包支付：已启用", icon: "Wallet", active: true },
  { name: "card", label: "银行卡支付", title: "银行卡支付：已关闭", icon: "CreditCard", disabled: true },
];
</script>

<template>
  <ReTags layout="stack" shape="rounded" :items="items" expand-direction="auto" aria-label="支付方式" />
</template>
```

- `items`：使用 `name` 唯一标识；`label` 用于无障碍名称及默认提示，`title` 可覆盖提示。
- `icon` 插槽：接收 `{ item, index }`，可放入已有品牌图标组件。
- `active`：用成功色显示激活底色、边框和勾选标记；`disabled`：降色显示，仍能聚焦查看提示。两者同时为 true 时 disabled 优先。组件不自行排序，列表顺序由调用方决定，插槽应通过 `item.name` 匹配品牌图标。
- `shape`：`rounded`（默认，圆角正方形）或 `circle`（圆形）。
- `expandDirection`：`right` / `left` / `up` / `down` 固定展开方向；默认 `auto` 优先向右，空间不足时结合视口及可滚动、裁切父容器选择可容纳的方向，所有方向都放不下时取溢出量最小者。不会突破宿主已有的裁切规则。
- 展开使用定位和 transform，收起与展开不改变布局占位；整组及展开间隙都能保持悬停，聚焦时也展开。
- `itemSize` / `iconSize` / `overlap` / `gap`：分别控制方块、图标、重叠宽度、展开间距，单位均为 px。
- `expandOnHover=false`：始终保持展开。
- 默认交互：触屏点任一标签会展开整组；点组外取消触屏保持状态，键盘焦点仍在组内时保持展开。按 Escape 收起，重新悬停、聚焦或触摸后可再次展开；每项提示支持悬停、聚焦和点击。
- 传入 `items` 时默认使用叠放布局，也可显式指定 `layout="stack"`。

已有的 `tabs` 调用保持工作区页签行为：`layout="default"` / `"idea"`、`v-model`、事件、插槽及 `ReTagsExpose` 实例方法仍由 `ReTabs` 提供。工作区实现仅在该分支按需加载。新增的图标组类型为 `ReTagsIconItem`，原 `ReTagsItem` 类型继续表示工作区页签项。
