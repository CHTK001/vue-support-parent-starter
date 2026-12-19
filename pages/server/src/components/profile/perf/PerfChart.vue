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
 *
 * <p><b>实时平滑滚动</b>：传入与 values 一一对应的采样时刻 {@code times} 后，图表以
 * requestAnimationFrame 按「距最新样本已过时间 ÷ 采样间隔」计算滚动进度，整条曲线（含最新点的
 * 右延段）连续左移；新样本到达时进度归零，视觉上无跳变。系统开启「减弱动态效果」时退回静态。</p>
 *
 * <p><b>悬停</b>：十字线跟随光标，各曲线在光标处打点（线性插值），浮层紧随光标并在右 / 下越界时翻转。</p>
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
  /** 与 values 一一对应的采样时刻（毫秒时间戳）；提供后图表随时间平滑左移 */
  times?: number[] | null;
}>(), {
  min: 0,
  max: null,
  height: 120,
  capacity: 60,
  grid: true,
  hover: true,
  tooltip: undefined,
  ariaLabel: "",
  times: null,
});

const gid = `pf-grade-${++chartSeed}`;

const root = ref<HTMLElement | null>(null);
const width = ref(320);
/** 光标在图表内的位置（px）；离开时为 null */
const hoverX = ref<number | null>(null);
const hoverY = ref<number | null>(null);
/** 用于驱动平滑滚动的当前时刻 */
const nowMs = ref(Date.now());
let ro: ResizeObserver | null = null;
let raf = 0;
let reduceMotion = false;

onMounted(() => {
  const el = root.value;
  if (!el) return;
  const measure = () => {
    const cw = el.clientWidth;
    if (cw > 0) width.value = Math.round(cw);
  };
  measure();
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(measure);
    ro.observe(el);
  }
  try {
    reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    reduceMotion = false;
  }
  if (typeof requestAnimationFrame !== "undefined") raf = requestAnimationFrame(tick);
});
onBeforeUnmount(() => {
  ro?.disconnect();
  ro = null;
  if (raf && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(raf);
});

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

/** 样本数（多曲线取最长） */
const sampleCount = computed(() => props.series.reduce((m, s) => Math.max(m, s.values.length), 0));

/** 采样节奏（毫秒）：最近若干间隔的中位数；无 times / 数据不足返回 null */
const cadence = computed<{ dt: number; last: number } | null>(() => {
  const t = props.times;
  if (!t || t.length < 2 || sampleCount.value < 2) return null;
  const diffs: number[] = [];
  for (let i = Math.max(1, t.length - 6); i < t.length; i++) {
    const d = t[i] - t[i - 1];
    if (Number.isFinite(d) && d > 0) diffs.push(d);
  }
  if (!diffs.length) return null;
  diffs.sort((a, b) => a - b);
  const dt = diffs[Math.floor(diffs.length / 2)];
  if (!Number.isFinite(dt) || dt <= 0 || dt > 15000) return null;
  const last = t[t.length - 1];
  return Number.isFinite(last) ? { dt, last } : null;
});

/** 滚动进度（0–1）：距最新样本已过时间 ÷ 采样间隔；新样本到达即归零继续左移 */
const progress = computed(() => {
  const c = cadence.value;
  if (!c || reduceMotion) return 0;
  const raw = (nowMs.value - c.last) / c.dt;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(0.9999, raw);
});

/** 逐帧推进：只有进度确实变化时才写 nowMs，静止（无新样本）时不触发重绘 */
function tick(): void {
  if (typeof requestAnimationFrame !== "undefined") raf = requestAnimationFrame(tick);
  if (typeof document !== "undefined" && document.hidden) return;
  const c = cadence.value;
  if (!c) return;
  const raw = Math.max(0, Math.min(0.9999, (Date.now() - c.last) / c.dt));
  if (Math.abs(raw - progress.value) > 0.0008) nowMs.value = Date.now();
}

const model = computed(() => {
  const w = Math.max(1, width.value);
  const h = props.height;
  const baseY = h - padB;
  const n = sampleCount.value;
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
  const p = n > 1 ? progress.value : 0;
  const step = n > 1 ? w / (n - 1) : w;
  /** 第 i 个样本的 x：最新样本固定在最右，随时间进度 p 整体向左移动（新样本到达时 p 归零、索引前移一位，视觉连续） */
  const xOf = (i: number) => (n <= 1 ? (i <= 0 ? 0 : w) : w - (n - 1 - i + p) * step);
  const yOf = (v: number) => padT + (1 - (Math.max(lo, Math.min(top, v)) - lo) / span) * (h - padT - padB);

  const lines = props.series.map(s => {
    const segs: Array<Array<{ x: number; y: number }>> = [];
    let cur: Array<{ x: number; y: number }> = [];
    let lastIdx = -1;
    const flush = () => {
      if (cur.length) {
        segs.push(cur);
        cur = [];
      }
    };
    s.values.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) {
        flush();
        return;
      }
      cur.push({ x: xOf(i), y: yOf(v) });
      lastIdx = i;
    });
    flush();

    // 只有一个采样点时画成铺满宽度的水平线（Argus 单点也保留一条基线）
    if (n === 1 && segs.length === 1 && segs[0].length === 1) {
      const q = segs[0][0];
      segs[0] = [{ x: 0, y: q.y }, { x: w, y: q.y }];
    } else if (n > 1 && segs.length && lastIdx === n - 1) {
      // 平滑滚动：最新样本点仍在图内左移，把最后一段向右延伸到图右边界（保持末值），
      // 形成任务管理器那种连续波形；新样本到达时新点出现在右边界，视觉连续。
      const tail = segs[segs.length - 1];
      const last = tail[tail.length - 1];
      if (last.x < w - 0.01) tail.push({ x: w, y: last.y });
    }

    let line = "";
    let area = "";
    const dots: Array<{ x: number; y: number }> = [];
    for (const seg of segs) {
      if (seg.length === 1) {
        dots.push(seg[0]);
        continue;
      }
      line += seg.map((q, i) => `${i === 0 ? "M" : "L"}${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join(" ");
      if (s.fill) {
        const first = seg[0];
        const last = seg[seg.length - 1];
        area += `M${first.x.toFixed(2)} ${baseY.toFixed(2)} ` +
          seg.map(q => `L${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join(" ") +
          ` L${last.x.toFixed(2)} ${baseY.toFixed(2)} Z`;
      }
    }
    return { series: s, line, area, dots };
  });

  const gridX: number[] = [];
  if (props.grid) {
    for (let k = 1; k <= 3; k++) gridX.push((w * k) / 4);
  }
  return { w, h, baseY, lines, gridX, n, yOf };
});

function onMove(e: PointerEvent): void {
  if (!props.hover) return;
  const el = root.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return;
  hoverX.value = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
  hoverY.value = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
}
function onLeave(): void {
  hoverX.value = null;
  hoverY.value = null;
}

/** 光标处样本位置的线性插值（fi 为浮点样本下标；超出末尾按末值延伸，与右延段一致） */
function valueAt(values: Array<number | null>, fi: number, last: number): number | null {
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (fi >= last) return ok(values[last]) ? values[last] : null;
  if (fi <= 0) return ok(values[0]) ? values[0] : null;
  const i0 = Math.floor(fi);
  const i1 = Math.min(last, i0 + 1);
  const f = fi - i0;
  const a = values[i0];
  const b = values[i1];
  if (!ok(a) && !ok(b)) return null;
  if (!ok(a)) return b as number;
  if (!ok(b)) return a;
  return a + (b - a) * f;
}

/** 悬停：十字线跟随光标 + 各曲线在光标处打点 + 浮层（数据取最近样本） */
const hover = computed(() => {
  const cx = hoverX.value;
  const cy = hoverY.value;
  if (cx == null || cy == null) return null;
  const { w, h, n, yOf } = model.value;
  if (n <= 0) return null;
  const fx = w > 0 ? cx / w : 0;
  const p = n > 1 ? progress.value : 0;
  const fi = n > 1 ? fx * (n - 1) - p : 0;
  const idx = Math.max(0, Math.min(n - 1, Math.round(fi)));
  let lines: string[] = [];
  if (props.tooltip) {
    lines = props.tooltip(idx) || [];
  } else {
    lines = props.series.map(s => {
      const v = s.values[idx];
      return v == null ? "—" : String(Math.round(v * 10) / 10);
    });
  }
  const dots: Array<{ x: number; y: number; color: string }> = [];
  if (n > 1) {
    for (const s of props.series) {
      const v = valueAt(s.values, fi, n - 1);
      if (v != null) dots.push({ x: cx, y: yOf(v), color: s.color });
    }
  }
  const right = cx > w * 0.6;
  const above = cy > h * 0.58;
  return { cx, cy, lines, dots, right, above };
});

const hasAny = computed(() => props.series.some(s => s.values.some(v => v != null && Number.isFinite(v))));
</script>

<template>
  <div
    ref="root"
    class="pf-chart"
    :style="{ height: `${height}px` }"
    :data-empty="hasAny ? '0' : '1'"
    @pointerenter="onMove"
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

      <!-- 悬停十字线与打点 -->
      <template v-if="hover">
        <line class="pf-chart__cross" :x1="hover.cx" :x2="hover.cx" :y1="0" :y2="model.h" />
        <circle
          v-for="(dp, di) in hover.dots"
          :key="`hd-${di}`"
          class="pf-chart__hover-dot"
          :cx="dp.x"
          :cy="dp.y"
          r="3.2"
          :fill="dp.color"
        />
      </template>
    </svg>

    <div
      v-if="hover && hover.lines.length"
      class="pf-chart__tip"
      :class="{ 'is-right': hover.right, 'is-above': hover.above }"
      :style="{ left: `${hover.cx}px`, top: `${hover.cy}px` }"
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
  overflow: visible;
  touch-action: pan-y;
  cursor: crosshair;
}
/* 曲线 / 网格被 SVG 视口裁切（滚动时左侧出界的点不画出），浮层可以溢出图表边缘不被裁掉 */
.pf-chart__svg { display: block; width: 100%; height: 100%; overflow: hidden; }
.pf-chart__grid line { stroke: var(--argus-stroke); stroke-width: 1; shape-rendering: crispEdges; }
.pf-chart__line { stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.pf-chart__cross { stroke: var(--argus-ink-2); stroke-width: 1; stroke-dasharray: 4 3; opacity: 0.85; pointer-events: none; }
.pf-chart__hover-dot { stroke: var(--argus-layer-strong); stroke-width: 1.6; pointer-events: none; }
.pf-chart__tip {
  position: absolute;
  z-index: 6;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 10px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 7px;
  background: var(--argus-layer-strong);
  backdrop-filter: blur(10px);
  box-shadow: 0 8px 22px rgb(0 0 0 / 0.16);
  color: var(--argus-ink);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  pointer-events: none;
  transform: translate(14px, 12px);
  transition: none;
}
.pf-chart__tip.is-right { transform: translate(calc(-100% - 14px), 12px); }
.pf-chart__tip.is-above { transform: translate(14px, calc(-100% - 12px)); }
.pf-chart__tip.is-right.is-above { transform: translate(calc(-100% - 14px), calc(-100% - 12px)); }
.pf-chart__tip-head { color: var(--argus-ink-2); font-size: 11px; }
.pf-chart__tip-row { font-variant-numeric: tabular-nums; font-weight: 500; }
</style>
