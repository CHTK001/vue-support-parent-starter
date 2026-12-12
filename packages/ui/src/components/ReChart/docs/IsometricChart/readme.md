# IsometricChart 立体柱图

`<ReChart type="isometric" :isometric="data" />`

等距投影（isometric）的分组柱矩阵：横向轴是时间 / 类目，纵深轴是分组，
每块地砖上立一根柱子。适合「多个分组 × 多个时间点」的横向比较——比并排柱好读、
比堆叠柱更容易看出某一组自己的走势。

## 例子

```vue
<script setup lang="ts">
import { computed } from "vue";
import ReChart from "@repo/ui/re-chart";
import type { ReChartIsometricData } from "@repo/ui/re-chart";

const data = computed<ReChartIsometricData>(() => ({
  columns: ["12-01", "12-02", "12-03", "12-04", "12-05", "12-06", "12-07"].map((label) => ({
    key: label,
    label,
  })),
  rows: [
    { key: "web", label: "网页", meta: "12 人" },
    { key: "app", label: "应用", meta: "4 人" },
    { key: "gitee", label: "Gitee", meta: "1 人" },
  ],
  metrics: [
    { key: "total", label: "登录次数", values: [[8, 6, 9, 4, 7, 5, 10], [2, 3, 1, 4, 2, 1, 3], [1, 0, 0, 1, 0, 0, 1]] },
    { key: "success", label: "成功", values: [[7, 6, 8, 4, 6, 5, 9], [2, 2, 1, 4, 2, 1, 3], [1, 0, 0, 1, 0, 0, 1]] },
    { key: "fail", label: "失败", values: [[1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]] },
  ],
  unit: "次",
  note: "在线用户 · 近 7 天登录",
}));
</script>

<template>
  <ReChart type="isometric" :isometric="data" height="320px" />
</template>
```

## 数据契约

```ts
interface ReChartIsometricData {
  columns: IsometricAxisItem[];   // 横向轴（时间 / 类目）
  rows: IsometricAxisItem[];      // 纵深轴（分组 / 系列）
  metrics: IsometricMetric[];     // 可切换口径，首项默认，至少 1 项
  unit?: string;                  // 悬停读数的单位，如 "次"
  note?: string;                  // 图例右侧的一行说明
}

interface IsometricAxisItem {
  key: string;                    // 稳定键：选中事件与数值矩阵都按它取数
  label: string;                  // 轴标签 / 图例文案
  color?: string;                 // 柱色：hex / rgb / CSS 变量；不填按行序取 koi 令牌
  meta?: string;                  // 图例第二行（如账号数）
}

interface IsometricMetric {
  key: string;                    // 口径键
  label: string;                  // 切换条文案
  values: number[][];             // values[行下标][列下标]
}
```

形状不符时面板渲染空态并告警；上游字段名不同请在 `views[].transform` 里显式归一。
`values` 缺项 / 非数字 / 负数按 0 处理，行列不对齐时按 0 补齐。

## 交互

- **口径切换**：`metrics` 多于一项时右上角出现分段条；切换后柱高做生长插值。
  宿主自带抬头时可传 `:isometric-chrome="false"` 只留画布。
- **悬停**：整行整列联动高亮、其余压暗，柱顶浮出「分组 · 列 / 口径读数」。
- **点击**：抛出 `select`，载荷 `{ type: "isometric", rowKey, columnKey, metricKey, value }`。
- **动画**：挂载与口径切换时从当前高度生长到目标高度；系统开启
  `prefers-reduced-motion` 时直接落位。

## 约束

- 建议 `columns` 4~10 列、`rows` 不超过 6 行；超密时整体等比缩小而不是溢出画布。
- 所有柱体在 640 × 360 的 viewBox 内计算，外层等比缩放；给一个确定高度（如 300px）。
- 配色只取 koi 令牌（`--graph-group-*` 分类色、`--bg-*` / `--text-*` / `--border-*`），
  柱面三档明度由「原色向容器底色混色」得到，明暗主题自动跟随。
