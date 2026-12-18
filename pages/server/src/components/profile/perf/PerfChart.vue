<script lang="ts">
/** 模块级序号：保证同页多张图的渐变 id 唯一 */
let chartSeed = 0;
</script>

<script setup lang="ts">
/**
 * Argus 风格折线 / 面积图（轻量 SVG，无第三方图表库）。
 *
 * <p>对齐 Argus `charts` 的画法：固定量程（如 0–100%）、左侧不留白、可叠加一条实线与一条虚线、
 * 垂向网格线、悬停显示十字线与浮层（第一行「N 秒前」，其后每线一行）。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { ChartSeries } from "./types";

const props = withDefaults(defineProps<{
  series: ChartSeries[];
  min?: number;
  /** 固定上限（如 100 / 内存总量 MB）；null 表示按数据取整 */
  max?: number | null;
  height?: number;
  /** 槽位数（默认 60，仅用于判断单点铺平） */
  capacity?: number;
  grid?: boolean;
  hover?: boolean;
  /** 悬停浮层文案（第 0 行标题 + 每线一行）；未提供时用默认值 */
  tooltip?: (index: number) => string[];
  ariaLabel?: string;
}>(), {
  min: 0,
  max: null,
  height: 120,
  capacity: 60,
  grid: true,
  hover: true,
  tooltip: undefined,
  ariaLabel: "",
});

const gid = `pf-grade-${++chartSeed}`;

const root = ref<HTMLElement | null>(null);
const width = ref(320);
const hoverIdx = ref<number | null>(null);
let ro: ResizeObserver | null = null;
let clipped = false;

onMounted(() => {
  const el = root.value;
  if (!el) return;
  const measure = () => {
    const cw = el.clientWidth;
    if (cw > 0) width.value = Math.round(cw);
    clipped = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
  };
  measure();
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(measure);
    ro.observe(el);
  }
});
onBeforeUnmount(() => ro?.disconnect());

/** 取整上限：1 / 2 / 2.5 / 5 × 10^n 中不小于 v 的最小值 */
function niceMax(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * base >= v) return m * base;
  }
  return 10 * base;
}

const padT = 3;
const padB = 3;

const model = computed(() => {
  const w = Math.max(1, width.value);
  const h = props.height;
  const baseY = h - padB;
  const n = props.series.reduce((m, s) => Math.max(m, s.values.length), 0);
  let dataMax = 0;
  for (const s of props.series) {
    for (const v of s.values) {
      if (v != null && Number.isFinite(v)) dataMax = Math.max(dataMax, v);
    }
  }
  const fixed = props.max;
  const top = fixed != null && fixed > 0 ? fixed : niceMax(dataMax * 1.05);
  const lo = props.min;
  const span = Math.max(1e-9, top - lo);
  const xOf = (i: number) => (n <= 1 ? w : (i / (n - 1)) * w);
  const yOf = (v: number) => padT + (1 - (Math.max(lo, Math.min(top, v)) - lo) / span) * (h - padT - padB);

  const lines = props.series.map(s => {
    const segs: Array<Array<{ x: number; y: number }>> = [];
    let cur: Array<{ x: number; y: number }> = [];
    s.values.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) {
        if (cur.length) segs.push(cur);
        cur = [];
        return;
      }
      cur.push({ x: xOf(i), y: yOf(v) });
    });
    if (cur.length) segs.push(cur);

    // 只有一个采样点时画成铺满宽度的水平线（Argus 单点也保留一条基线）
    if (n === 1 && segs.length === 1 && segs[0].length === 1) {
      const p = segs[0][0];
      segs[0] = [{ x: 0, y: p.y }, { x: w, y: p.y }];
    }

    let line = "";
    let area = "";
    const dots: Array<{ x: number; y: number }> = [];
    for (const seg of segs) {
      if (seg.length === 1) {
        dots.push(seg[0]);
        continue;
      }
      line += seg.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
      if (s.fill) {
        const first = seg[0];
        const last = seg[seg.length - 1];
        area += `M${first.x.toFixed(2)} ${baseY.toFixed(2)} ` +
          seg.map(p => `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") +
          ` L${last.x.toFixed(2)} ${baseY.toFixed(2)} Z`;
      }
    }
    return { series: s, line, area, dots };
  });

  const gridX: number[] = [];
  if (props.grid) {
    for (let k = 1; k <= 3; k++) gridX.push((w * k) / 4);
  }
  return { w, h, baseY, lines, gridX, n };
});

function indexFromEvent(e: PointerEvent): number | null {
  const el = root.value;
  if (!el) return null;
  const n = model.value.n;
  if (n <= 0) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return null;
  const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  return Math.round(fx * (n - 1));
}

function onMove(e: PointerEvent): void {
  if (!props.hover) return;
  hoverIdx.value = indexFromEvent(e);
}
function onLeave(): void {
  hoverIdx.value = null;
}

/** 悬停竖线的 x 位置与浮层数据 */
const hover = computed(() => {
  const idx = hoverIdx.value;
  const n = model.value.n;
  if (idx == null || idx < 0 || idx >= n) return null;
  const x = n <= 1 ? model.value.w : (idx / (n - 1)) * model.value.w;
  let lines: string[] = [];
  if (props.tooltip) {
    lines = props.tooltip(idx) || [];
  } else {
    lines = props.series.map(s => {
      const v = s.values[idx];
      return v == null ? "—" : String(Math.round(v * 10) / 10);
    });
  }
  const right = x > model.value.w * 0.62;
  return { idx, x, lines, right };
});

const hasAny = computed(() => props.series.some(s => s.values.some(v => v != null && Number.isFinite(v))));
</script>

<template>
  <div
    ref="root"
    class="pf-chart"
    :style="{ height: `${height}px` }"
    :data-empty="hasAny ? '0' : '1'"
    @pointermove="onMove"
    @pointerleave="onLeave"
  >
    <svg
      class="pf-chart__svg"
      :width="model.w"
      :height="model.h"
      :viewBox="`0 0 ${model.w} ${model.h}`"
      :aria-label="ariaLabel || undefined"
      role="img"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient v-for="(ln, li) in model.lines.filter(l => l.series.fill)" :key="`g-${li}`" :id="`${gid}-${li}`" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" :style="{ stopColor: model.lines.filter(l => l.series.fill)[li].series.color }" stop-opacity="0.28" />
          <stop offset="1" :style="{ stopColor: model.lines.filter(l => l.series.fill)[li].series.color }" stop-opacity="0.03" />
        </linearGradient>
      </defs>

      <!-- 垂向网格线（Argus 网格：四条分隔） -->
      <g v-if="grid" class="pf-chart__grid">
        <line v-for="(gx, gi) in model.gridX" :key="`grid-${gi}`" :x1="gx" :x2="gx" :y1="0" :y2="model.h" />
      </g>

      <!-- 面积填充 -->
      <template v-for="(ln, li) in model.lines" :key="`a-${li}`">
        <path v-if="ln.series.fill && ln.area" :d="ln.area" :fill="`url(#${gid}-${model.lines.filter(l => l.series.fill).findIndex(l => l === ln)})`" />
      </template>

      <!-- 折线 -->
      <template v-for="(ln, li) in model.lines" :key="`l-${li}`">
        <path
          v-if="ln.line"
          class="pf-chart__line"
          :d="ln.line"
          :stroke="ln.series.color"
          :stroke-dasharray="ln.series.dashed ? '5 4' : undefined"
          fill="none"
        />
        <circle v-for="(dp, di) in ln.dots" :key="`d-${li}-${di}`" :cx="dp.x" :cy="dp.y" r="1.8" :fill="ln.series.color" />
      </template>

      <!-- 悬停竖线 -->
      <line v-if="hover" class="pf-chart__cross" :x1="hover.x" :x2="hover.x" :y1="0" :y2="model.h" />
    </svg>

    <div
      v-if="hover && hover.lines.length"
      class="pf-chart__tip"
      :class="{ 'is-right': hover.right }"
      :style="{ left: `${hover.x + (hover.right ? -10 : 10)}px` }"
    >
      <span v-for="(line, i) in hover.lines" :key="i" :class="i === 0 ? 'pf-chart__tip-head' : 'pf-chart__tip-row'">{{ line }}</span>
    </div>
  </div>
</template>

<style scoped>
.pf-chart {
  position: relative;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  touch-action: pan-y;
}
.pf-chart__svg { display: block; width: 100%; height: 100%; overflow: visible; }
.pf-chart__grid line { stroke: var(--argus-stroke); stroke-width: 1; shape-rendering: crispEdges; }
.pf-chart__line { stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.pf-chart__cross { stroke: var(--argus-ink-3); stroke-width: 1; stroke-dasharray: 3 3; pointer-events: none; }
.pf-chart__tip {
  position: absolute;
  top: 4px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 9px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 6px;
  background: var(--argus-layer-strong);
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 18px rgb(0 0 0 / 0.12);
  color: var(--argus-ink);
  font-size: 11px;
  line-height: 1.35;
  white-space: nowrap;
  pointer-events: none;
}
.pf-chart__tip.is-right { transform: translateX(-100%); }
.pf-chart__tip-head { color: var(--argus-ink-3); font-size: 10px; }
.pf-chart__tip-row { font-variant-numeric: tabular-nums; }
</style>
