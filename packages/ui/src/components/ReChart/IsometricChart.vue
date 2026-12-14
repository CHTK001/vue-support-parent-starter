<template>
  <div class="re-chart-iso" :style="{ height }" @mouseleave="clearHover">
    <div v-if="!data" class="re-chart-iso__empty">
      <span class="re-chart-iso__empty-title">暂无可展示的立体柱图数据</span>
      <span class="re-chart-iso__empty-desc">
        数据结构须为 { columns, rows, metrics }；来源形状不同请传入 transform 归一
      </span>
    </div>

    <div v-else-if="!rows.length || !columns.length" class="re-chart-iso__empty">
      <span class="re-chart-iso__empty-title">立体柱图还没有行或列</span>
      <span class="re-chart-iso__empty-desc">columns / rows 至少各给一项才会出图</span>
    </div>

    <template v-else>
      <header v-if="chrome" class="re-chart-iso__head">
        <div class="re-chart-iso__legend" aria-label="图例">
          <span v-for="(row, rowIndex) in rows" :key="row.key" class="re-chart-iso__chip">
            <i class="re-chart-iso__swatch" :style="{ background: rowColor(row, rowIndex) }" />
            <span class="re-chart-iso__chip-label">{{ row.label }}</span>
            <small v-if="row.meta">{{ row.meta }}</small>
          </span>
        </div>
        <div v-if="metrics.length > 1" class="re-chart-iso__metrics" role="tablist" aria-label="数值口径">
          <button
            v-for="metric in metrics"
            :key="metric.key"
            type="button"
            role="tab"
            class="re-chart-iso__metric"
            :class="{ 'is-active': metric.key === activeMetricKey }"
            :aria-selected="metric.key === activeMetricKey"
            @click="switchMetric(metric.key)"
          >
            {{ metric.label }}
          </button>
        </div>
      </header>

      <div ref="stageRef" class="re-chart-iso__stage">
        <svg
          class="re-chart-iso__svg"
          :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          :aria-label="chartSummary"
        >
          <!-- 网格线（前平面口径） -->
          <g class="re-chart-iso__grid">
            <line
              v-for="line in gridLines"
              :key="line.frac"
              :x1="PLOT_LEFT"
              :x2="PLOT_RIGHT"
              :y1="line.y"
              :y2="line.y"
              :class="{ 'is-baseline': line.frac === 0 }"
            />
            <text
              v-for="line in gridLines"
              :key="`t-${line.frac}`"
              :x="PLOT_LEFT - 10"
              :y="line.y + 4"
              text-anchor="end"
            >{{ line.label }}</text>
          </g>

          <!-- 柱体：背面行先画、前面行后画（画家顺序），悬停整行整列联动 -->
          <g
            v-for="bar in bars"
            :key="`${bar.rowKey}|${bar.columnKey}`"
            class="re-chart-iso__bar"
            tabindex="0"
            role="button"
            :aria-label="barAria(bar)"
            :style="{ opacity: barOpacity(bar), '--iso-color': bar.color }"
            @mouseenter="onBarHover(bar, $event)"
            @mousemove="onBarHover(bar, $event)"
            @click="pickBar(bar)"
            @focus="onBarFocus(bar, $event)"
            @blur="clearHover"
            @keydown.enter.prevent="pickBar(bar)"
            @keydown.space.prevent="pickBar(bar)"
          >
            <polygon class="face face-right" :points="bar.rightPoints" :style="{ fill: rightFill(bar) }" />
            <polygon class="face face-top" :points="bar.topPoints" :style="{ fill: bar.color }" />
            <polygon class="face face-front face-front--solid" :points="bar.frontPoints" :style="{ fill: frontFill(bar) }" />
          </g>

          <!-- 峰值 / 悬停读数标在柱顶 -->
          <text
            v-if="labelBar"
            class="re-chart-iso__peak"
            :x="labelBar.labelX"
            :y="labelBar.labelY"
            text-anchor="middle"
          >{{ formatValue(labelBar.value) }}{{ unitText }}</text>

          <!-- 列标签 -->
          <text
            v-for="col in columns"
            :key="col.key"
            class="re-chart-iso__axis"
            :x="columnCenter(colIndexOf(col.key))"
            :y="BASE_Y + 24"
            text-anchor="middle"
          >{{ col.label }}</text>
        </svg>

        <div v-if="hoverBar && tooltipStyle" class="re-chart-iso__tooltip" :style="tooltipStyle">
          {{ tooltipText }}
        </div>
      </div>

      <p v-if="chrome && data.note" class="re-chart-iso__note">{{ data.note }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * 立体柱图（ReChart type="isometric"）。
 *
 * 等距投影的分组柱矩阵：横向轴是时间 / 类目，纵深轴是分组，每根柱子是
 * 「某组 × 某列」的一个值。悬停时整行整列联动高亮并浮出读数，点击抛出
 * `select` 交宿主处置。同一份矩阵可带多个口径（登录次数 / 成功 / 失败），
 * 面板顶部渲染口径切换条，切换时柱高做生长插值。
 *
 * 配色只取 koi 令牌：分组色缺省按行序取 `--graph-group-*`，三面明度由
 * 「原色向容器底色混色」得到，明暗主题自动跟随。
 */
import { computed, onBeforeUnmount, ref, watch, type CSSProperties } from "vue";
import type {
  IsometricAxisItem,
  IsometricMetric,
  ReChartIsometricData,
} from "./types";

const props = withDefaults(
  defineProps<{
    /** 立体柱图数据；null 时渲染空态 */
    data: ReChartIsometricData | null;
    /** 容器高度（ReChart 传入，口径与其它子视图一致） */
    height?: string;
    /** 是否渲染面板抬头（图例 + 口径切换 + 说明） */
    chrome?: boolean;
  }>(),
  { height: "100%", chrome: true },
);

const emit = defineEmits<{
  /** 点击某根柱子：{ rowKey, columnKey, metricKey, value } */
  (
    e: "select",
    payload: { rowKey: string; columnKey: string; metricKey: string; value: number },
  ): void;
}>();

/* ==================== 画布几何（640 × 400 设计坐标，外层等比缩放） ==================== */

const VIEW_W = 640;
const VIEW_H = 400;
const PLOT_LEFT = 64;
const PLOT_RIGHT = 616;
const BASE_Y = 332;
const TOP_Y = 70;
/** 柱宽与纵深向量（投影到右上方） */
const BAR_W = 34;
const DEPTH_X = 16;
const DEPTH_Y = -12;
/** 列步长上限：列少时不拉得过稀，居中摆放 */
const MAX_STEP_X = 84;

const rows = computed<IsometricAxisItem[]>(() => props.data?.rows ?? []);
const columns = computed<IsometricAxisItem[]>(() => props.data?.columns ?? []);
const metrics = computed<IsometricMetric[]>(() => props.data?.metrics ?? []);
const unitText = computed(() => props.data?.unit ?? "");

/** 当前口径（首项缺省；数据变更导致口径不存在时回落首项） */
const activeMetricKey = ref("");
watch(
  metrics,
  (list) => {
    if (list.length && !list.some((m) => m.key === activeMetricKey.value)) {
      activeMetricKey.value = list[0].key;
    }
  },
  { immediate: true },
);
const activeMetric = computed<IsometricMetric | null>(
  () => metrics.value.find((m) => m.key === activeMetricKey.value) ?? metrics.value[0] ?? null,
);

function switchMetric(key: string) {
  activeMetricKey.value = key;
}

/** 某个口径在 [行][列] 的取值：越界 / 非数字 / 负数按 0 */
function metricValue(metric: IsometricMetric | null, rowIndex: number, colIndex: number): number {
  const raw = metric?.values?.[rowIndex]?.[colIndex];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/** 当前口径的目标矩阵（真实值） */
const targetValues = computed<number[][]>(() =>
  rows.value.map((_, r) => columns.value.map((__, c) => metricValue(activeMetric.value, r, c))),
);

/** 全口径最大值：切换口径时不重标尺，柱高可横向比较 */
const globalMax = computed(() => {
  let max = 0;
  for (const metric of metrics.value) {
    for (const rowValues of metric.values ?? []) {
      for (const v of rowValues ?? []) {
        if (typeof v === "number" && Number.isFinite(v) && v > max) max = v;
      }
    }
  }
  return max;
});

/* ==================== 生长动画（挂载 / 切口径时插值到目标高度） ==================== */

/** 实际渲染值矩阵：动画期间在起点与目标之间插值 */
const displayValues = ref<number[][]>([]);
let rafId = 0;

function zeroMatrix(): number[][] {
  return rows.value.map(() => columns.value.map(() => 0));
}

function animateTo(target: number[][]) {
  cancelAnimationFrame(rafId);
  const from = displayValues.value;
  const startMatrix =
    from.length === target.length && from.every((row, i) => row.length === target[i]?.length)
      ? from
      : zeroMatrix();
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    displayValues.value = target.map((row) => [...row]);
    return;
  }
  const startedAt = performance.now();
  const duration = 480;
  const step = (now: number) => {
    const t = Math.min(1, (now - startedAt) / duration);
    const ease = 1 - Math.pow(1 - t, 3);
    displayValues.value = target.map((row, r) =>
      row.map((v, c) => (startMatrix[r]?.[c] ?? 0) + (v - (startMatrix[r]?.[c] ?? 0)) * ease),
    );
    if (t < 1) rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

watch(targetValues, (target) => animateTo(target), { immediate: true });
onBeforeUnmount(() => cancelAnimationFrame(rafId));

/* ==================== 几何布局 ==================== */

const geometry = computed(() => {
  const rowCount = Math.max(rows.value.length, 1);
  const colCount = Math.max(columns.value.length, 1);
  const depthSpanX = (rowCount - 1) * DEPTH_X;
  const maxBarH = BASE_Y - TOP_Y - (rowCount - 1) * Math.abs(DEPTH_Y);
  const availW = PLOT_RIGHT - PLOT_LEFT - depthSpanX - BAR_W;
  const rawStep = colCount > 1 ? availW / (colCount - 1) : 0;
  const stepX = Math.min(rawStep, MAX_STEP_X);
  const totalSpan = (colCount - 1) * stepX + BAR_W + depthSpanX;
  const startX = PLOT_LEFT + (PLOT_RIGHT - PLOT_LEFT - totalSpan) / 2;
  return { depthSpanX, maxBarH, stepX, startX };
});

/** 某行在画面上的纵深偏移：背面行（下标小）向右上退，前面行贴底 */
function rowOffset(rowIndex: number): { x: number; y: number } {
  const back = rows.value.length - 1 - rowIndex;
  return { x: back * DEPTH_X, y: back * DEPTH_Y };
}

function rowColor(row: IsometricAxisItem, rowIndex: number): string {
  return row.color ?? `var(--graph-group-${(rowIndex % 6) + 1})`;
}

interface IsoBar {
  rowIndex: number;
  colIndex: number;
  rowKey: string;
  columnKey: string;
  rowLabel: string;
  columnLabel: string;
  value: number;
  color: string;
  x: number;
  yBase: number;
  h: number;
  frontPoints: string;
  topPoints: string;
  rightPoints: string;
  labelX: number;
  labelY: number;
}

const bars = computed<IsoBar[]>(() => {
  const { startX, stepX, maxBarH } = geometry.value;
  const scaleMax = globalMax.value > 0 ? globalMax.value : 1;
  const list: IsoBar[] = [];
  // 画家顺序：背面行先画（下标小在前），前面行后画盖住背面
  for (let r = 0; r < rows.value.length; r += 1) {
    const offset = rowOffset(r);
    for (let c = 0; c < columns.value.length; c += 1) {
      const value = displayValues.value[r]?.[c] ?? 0;
      const x = startX + c * stepX + offset.x;
      const yBase = BASE_Y + offset.y;
      const h = (value / scaleMax) * maxBarH;
      const topY = yBase - h;
      list.push({
        rowIndex: r,
        colIndex: c,
        rowKey: rows.value[r].key,
        columnKey: columns.value[c].key,
        rowLabel: rows.value[r].label,
        columnLabel: columns.value[c].label,
        value,
        color: rowColor(rows.value[r], r),
        x,
        yBase,
        h,
        frontPoints: `${x},${topY} ${x + BAR_W},${topY} ${x + BAR_W},${yBase} ${x},${yBase}`,
        topPoints:
          `${x},${topY} ${x + BAR_W},${topY} ` +
          `${x + BAR_W + DEPTH_X},${topY + DEPTH_Y} ${x + DEPTH_X},${topY + DEPTH_Y}`,
        rightPoints:
          `${x + BAR_W},${topY} ${x + BAR_W + DEPTH_X},${topY + DEPTH_Y} ` +
          `${x + BAR_W + DEPTH_X},${yBase + DEPTH_Y} ${x + BAR_W},${yBase}`,
        labelX: x + BAR_W / 2 + DEPTH_X / 2,
        labelY: topY + DEPTH_Y - 8,
      });
    }
  }
  return list;
});

/** 柱面明度：正面最亮、顶面取原色、右侧面压暗（向容器底色混色） */
function frontFill(bar: IsoBar): string {
  return `color-mix(in srgb, ${bar.color} 76%, var(--bg-container))`;
}
function rightFill(bar: IsoBar): string {
  return `color-mix(in srgb, ${bar.color} 52%, var(--bg-container))`;
}

function columnCenter(colIndex: number): number {
  return geometry.value.startX + colIndex * geometry.value.stepX + BAR_W / 2;
}
function colIndexOf(key: string): number {
  return columns.value.findIndex((c) => c.key === key);
}

/** 网格线（前平面）：0 / 25% / 50% / 75% / 全值五档 */
const gridLines = computed(() => {
  const { maxBarH } = geometry.value;
  const max = globalMax.value;
  return [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    frac,
    y: BASE_Y - frac * maxBarH,
    label: formatValue(Math.round(max * frac)),
  }));
});

function formatValue(v: number): string {
  return Math.round(v).toLocaleString("zh-CN");
}

/* ==================== 交互：悬停联动 + 点击 ==================== */

const stageRef = ref<HTMLElement | null>(null);
const hoverCell = ref<{ rowIndex: number; colIndex: number } | null>(null);
const tooltipStyle = ref<CSSProperties | null>(null);

const hoverBar = computed<IsoBar | null>(() => {
  const cell = hoverCell.value;
  if (!cell) return null;
  return (
    bars.value.find((b) => b.rowIndex === cell.rowIndex && b.colIndex === cell.colIndex) ?? null
  );
});

/** 头顶读数：悬停时跟悬停柱，无悬停时标当前口径峰值柱 */
const labelBar = computed<IsoBar | null>(() => {
  if (hoverBar.value) return hoverBar.value;
  let peak: IsoBar | null = null;
  for (const bar of bars.value) {
    const real = metricValue(activeMetric.value, bar.rowIndex, bar.colIndex);
    if (real > 0 && (peak == null || real > peakDisplayValue(peak))) peak = bar;
  }
  return peak;
});
function peakDisplayValue(bar: IsoBar): number {
  return metricValue(activeMetric.value, bar.rowIndex, bar.colIndex);
}

const tooltipText = computed(() => {
  const bar = hoverBar.value;
  if (!bar) return "";
  const metricLabel = activeMetric.value?.label ?? "";
  return `${bar.rowLabel} · ${bar.columnLabel}：${metricLabel} ${formatValue(bar.value)}${unitText.value}`;
});

const chartSummary = computed(() => {
  const metricLabel = activeMetric.value?.label ?? "数值";
  return `立体柱图：${rows.value.length} 组 × ${columns.value.length} 列，口径「${metricLabel}」，最大值 ${formatValue(globalMax.value)}${unitText.value}`;
});

function barAria(bar: IsoBar): string {
  const metricLabel = activeMetric.value?.label ?? "";
  return `${bar.rowLabel}，${bar.columnLabel}，${metricLabel} ${formatValue(metricValue(activeMetric.value, bar.rowIndex, bar.colIndex))}${unitText.value}`;
}

function barOpacity(bar: IsoBar): number {
  const cell = hoverCell.value;
  if (!cell) return 1;
  return bar.rowIndex === cell.rowIndex || bar.colIndex === cell.colIndex ? 1 : 0.28;
}

function placeTooltip(x: number, y: number) {
  const stage = stageRef.value;
  const width = stage?.clientWidth ?? 0;
  const left = width > 0 ? Math.min(Math.max(x + 14, 8), Math.max(width - 230, 8)) : x + 14;
  tooltipStyle.value = { left: `${left}px`, top: `${Math.max(y - 10, 8)}px` };
}

function onBarHover(bar: IsoBar, event: MouseEvent) {
  hoverCell.value = { rowIndex: bar.rowIndex, colIndex: bar.colIndex };
  const stage = stageRef.value;
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  placeTooltip(event.clientX - rect.left, event.clientY - rect.top);
}

function onBarFocus(bar: IsoBar, event: FocusEvent) {
  hoverCell.value = { rowIndex: bar.rowIndex, colIndex: bar.colIndex };
  const stage = stageRef.value;
  const target = event.currentTarget as Element | null;
  if (!stage || !target) return;
  const stageRect = stage.getBoundingClientRect();
  const barRect = target.getBoundingClientRect();
  placeTooltip(
    barRect.left - stageRect.left + barRect.width / 2,
    barRect.top - stageRect.top,
  );
}

function clearHover() {
  hoverCell.value = null;
}

function pickBar(bar: IsoBar) {
  emit("select", {
    rowKey: bar.rowKey,
    columnKey: bar.columnKey,
    metricKey: activeMetric.value?.key ?? "",
    // 回真实口径值而非动画中间值
    value: metricValue(activeMetric.value, bar.rowIndex, bar.colIndex),
  });
}
</script>

<style scoped>
.re-chart-iso {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 280px;
  min-width: 0;
  font-size: 13px;
  color: var(--text-primary, var(--el-text-color-primary, #1f2430));
}

/* ---- 抬头：图例 + 口径切换 ---- */
.re-chart-iso__head {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
}

.re-chart-iso__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  min-width: 0;
}

.re-chart-iso__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary, #5c6270);
}

.re-chart-iso__chip small {
  font-size: 10.5px;
  color: var(--text-tertiary, #6b7280);
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-variant-numeric: tabular-nums;
}

.re-chart-iso__swatch {
  width: 11px;
  height: 11px;
  border-radius: 3px;
  flex-shrink: 0;
}

.re-chart-iso__metrics {
  margin-left: auto;
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--bg-fill, #f5f7fa);
}

.re-chart-iso__metric {
  border: none;
  background: transparent;
  padding: 3px 12px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 12px;
  color: var(--text-tertiary, #6b7280);
  cursor: pointer;
  transition: color 0.2s ease, background 0.2s ease;
}

.re-chart-iso__metric:hover {
  color: var(--text-primary, #1f2430);
}

.re-chart-iso__metric.is-active {
  background: var(--bg-container, #fff);
  color: var(--brand-600, var(--brand-500, #6d5dfc));
  font-weight: 600;
  box-shadow: 0 1px 4px rgb(15 23 42 / 8%);
}

/* ---- 画布 ---- */
.re-chart-iso__stage {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}

.re-chart-iso__svg {
  display: block;
  width: 100%;
  height: 100%;
}

.re-chart-iso__grid line {
  stroke: var(--border-subtle, #eef0f6);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}

.re-chart-iso__grid line.is-baseline {
  stroke: var(--border-default, #e3e6ef);
  stroke-dasharray: none;
}

.re-chart-iso__grid text,
.re-chart-iso__axis {
  fill: var(--text-tertiary, #6b7280);
  font-size: 11px;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-variant-numeric: tabular-nums;
}

.re-chart-iso__bar {
  cursor: pointer;
  outline: none;
  transition: opacity 0.18s ease;
}

.re-chart-iso__bar .face {
  stroke: var(--border-default, #e3e6ef);
  stroke-width: 1;
  stroke-linejoin: round;
}

/* color-mix() 不可用时内联 fill 会被浏览器丢弃、柱面落黑；先按行落纯色再由内联覆盖 */
.re-chart-iso__bar .face-front--solid {
  fill: var(--iso-color, var(--graph-group-1));
}
.re-chart-iso__bar .face-right {
  fill: var(--iso-color, var(--graph-group-1));
}

.re-chart-iso__bar:hover .face,
.re-chart-iso__bar:focus-visible .face {
  stroke: var(--brand-500, #6d5dfc);
}

.re-chart-iso__peak {
  fill: var(--text-primary, #1f2430);
  font-size: 12px;
  font-weight: 600;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.re-chart-iso__tooltip {
  position: absolute;
  z-index: 2;
  max-width: 230px;
  padding: 6px 10px;
  border: 1px solid var(--border-default, #e3e6ef);
  border-radius: 8px;
  background: var(--bg-container, #fff);
  color: var(--text-primary, #1f2430);
  font-size: 12px;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 6px 18px rgb(15 23 42 / 12%);
  transform: translateY(-100%);
  pointer-events: none;
}

.re-chart-iso__note {
  flex-shrink: 0;
  margin: 0;
  font-size: 11px;
  color: var(--text-tertiary, #6b7280);
}

/* ---- 空态 ---- */
.re-chart-iso__empty {
  flex: 1;
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px dashed var(--border-default, #e3e6ef);
  border-radius: var(--radius-lg, 12px);
  background: var(--bg-container, #fff);
}

.re-chart-iso__empty-title {
  font-size: 13px;
  color: var(--text-secondary, #5c6270);
}

.re-chart-iso__empty-desc {
  font-size: 11px;
  color: var(--text-tertiary, #6b7280);
}

@media (prefers-reduced-motion: reduce) {
  .re-chart-iso__bar,
  .re-chart-iso__metric {
    transition: none;
  }
}
</style>
