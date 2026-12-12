# 小型多指标（type="multiples"）

纵向堆叠的迷你趋势行：一屏看多个相关指标，共享同一条时间轴、同一条悬停十字准线与同一个事件标层。适合「延迟 / 连接数 / 连通性」这类要一起读的指标，避免多张图各自一套坐标轴。

## 例子

```vue
<script setup lang="ts">
import ReCharts from '@repo/ui/re-charts'
import type { ReChartMultiplesData } from '@repo/ui/re-charts'

const data: ReChartMultiplesData = {
  title: '指标趋势',
  labels: ['09:00', '09:05', '09:10', '09:15'],
  series: [
    { key: 'connect', label: '建连延迟', values: [12, 18, null, 15], kind: 'area', format: 'ms', goodWhen: 'down', zeroBased: true },
    { key: 'qps', label: '连接数', values: [3, 5, 0, 4], format: 'integer', zeroBased: true },
    { key: 'health', label: '连通性', values: [1, 1, 0, 1], kind: 'bar', format: 'percent' },
  ],
  events: [{ index: 2, label: '失败' }],
}
</script>

<template>
  <ReCharts type="multiples" :multiples="data" height="320px" />
</template>
```

## 数据契约

```ts
interface ReChartMultiplesData {
  title?: string
  subtitle?: string
  labels: string[]                    // 与每行 values 等长
  series: MultiplesSeries[]           // 至少一行
  events?: { index: number; label: string; color?: string }[]
  compare?: boolean                   // 对比开关初始状态
  compareLabel?: string               // 默认「对比」
}

interface MultiplesSeries {
  key: string
  label: string
  values: (number | null)[]           // null = 缺测
  previous?: (number | null)[]        // 对比期；有才显示对比开关
  color?: string                      // hex / rgb / CSS 变量
  kind?: 'line' | 'area' | 'bar'      // 默认 line
  goodWhen?: 'up' | 'down'            // 涨跌好坏方向，默认 up
  format?: 'number' | 'integer' | 'decimal' | 'percent' | 'ms' | 'duration' | 'bytes'
  precision?: number
  unit?: string
  zeroBased?: boolean                 // 纵轴从 0 起（柱图恒为 true）
  nullLabel?: string                  // 缺测文案，默认「未采集」
}
```

## 交互

- 指针在画布上移动：十字准线吸附到最近的刻度，四行同时显示该时刻读数；移出恢复最新值。
- 键盘：聚焦画布后 `←` / `→` 逐点查看，`Esc` 退出。
- 对比：只有某一行给了 `previous` 才出现开关；打开后画虚线/虚线描边，并在行首显示涨跌幅。
- 事件：`events[].index` 必须落在 `labels` 范围内，超出直接忽略；标记色默认 `--status-warning`。
- 入场：首次拿到宽度后做一次裁剪揭示动画；`prefers-reduced-motion: reduce` 时直接显示。

## 约束

- 颜色只取 koi 令牌：默认按行序使用 `--brand-500` / `--metric-*` / `--status-success`，宿主给了 `color` 就以宿主为准。
- 缺测值不补 0：折线断线、柱形缺格，悬停显示 `—`，与真实的 0 分开。
- 数值长度超过 `labels` 的部分不会画；少的部分按缺测处理。
- 组件不做单位换算之外的业务判断，也不访问接口。
