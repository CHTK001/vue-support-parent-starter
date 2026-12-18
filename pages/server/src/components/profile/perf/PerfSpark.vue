<script lang="ts">
/** 模块级序号：保证同页多个缩略图（多个网卡 / 磁盘）的渐变 id 互不冲突 */
let sparkSeed = 0;
</script>

<script setup lang="ts">
/**
 * 左侧设备栏的缩略曲线（Argus 76×40 预览框）。
 *
 * <p>固定视口 `0 0 76 40`、非等比拉伸 + `non-scaling-stroke`，只画线不交互；
 * 没有数据时保留空框（Argus 对无数据的网卡也是空框）。</p>
 */
import { computed } from "vue";

const props = withDefaults(defineProps<{
  values: Array<number | null>;
  /** 第二条虚线（网卡发送 / 磁盘写入） */
  values2?: Array<number | null> | null;
  color: string;
  max?: number | null;
  fill?: boolean;
}>(), { values2: null, max: null, fill: true });

const W = 76;
const H = 40;
const gid = `pf-spark-${++sparkSeed}`;

function pathOf(values: Array<number | null>, top: number): { line: string; area: string; dot: { x: number; y: number } | null } {
  const n = values.length;
  const baseY = H - 2;
  const padT = 3;
  const xOf = (i: number) => (n <= 1 ? W : (i / (n - 1)) * W);
  const yOf = (v: number) => padT + (1 - Math.max(0, Math.min(top, v)) / Math.max(1e-9, top)) * (baseY - padT);
  let line = "";
  let area = "";
  let dot: { x: number; y: number } | null = null;
  let seg: Array<{ x: number; y: number }> = [];
  const flush = () => {
    if (!seg.length) return;
    if (seg.length === 1) {
      dot = seg[0];
    } else {
      line += seg.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
      area += `M${seg[0].x.toFixed(2)} ${baseY} ` + seg.map(p => `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") + ` L${seg[seg.length - 1].x.toFixed(2)} ${baseY} Z`;
    }
    seg = [];
  };
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      flush();
      return;
    }
    seg.push({ x: xOf(i), y: yOf(v) });
  });
  flush();
  if (n === 1 && dot) {
    const p = dot as { x: number; y: number };
    line = `M0 ${p.y.toFixed(2)} L${W} ${p.y.toFixed(2)}`;
    area = `M0 ${baseY} L0 ${p.y.toFixed(2)} L${W} ${p.y.toFixed(2)} L${W} ${baseY} Z`;
    dot = null;
  }
  return { line, area, dot };
}

const view = computed(() => {
  let dataMax = 0;
  for (const v of props.values) if (v != null && Number.isFinite(v)) dataMax = Math.max(dataMax, v);
  if (props.values2) for (const v of props.values2) if (v != null && Number.isFinite(v)) dataMax = Math.max(dataMax, v);
  const fixed = props.max;
  const top = fixed != null && fixed > 0 ? fixed : (dataMax > 0 ? dataMax * 1.15 : 1);
  const first = pathOf(props.values, top);
  const second = props.values2 ? pathOf(props.values2, top) : null;
  const has = props.values.some(v => v != null && Number.isFinite(v)) || !!props.values2?.some(v => v != null && Number.isFinite(v));
  return { first, second, has };
});
</script>

<template>
  <svg class="pf-spark" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient :id="gid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :style="{ stopColor: color }" stop-opacity="0.34" />
        <stop offset="1" :style="{ stopColor: color }" stop-opacity="0.04" />
      </linearGradient>
    </defs>
    <path v-if="fill && view.first.area" :d="view.first.area" :fill="`url(#${gid})`" />
    <path v-if="view.first.line" :d="view.first.line" :stroke="color" fill="none" class="pf-spark__line" />
    <circle v-if="view.first.dot" :cx="view.first.dot.x" :cy="view.first.dot.y" r="1.6" :fill="color" />
    <path v-if="view.second?.line" :d="view.second.line" :stroke="color" fill="none" class="pf-spark__line is-dashed" />
    <circle v-if="view.second?.dot" :cx="view.second.dot.x" :cy="view.second.dot.y" r="1.4" :fill="color" />
  </svg>
</template>

<style scoped>
.pf-spark { display: block; width: 100%; height: 100%; }
.pf-spark__line { stroke-width: 1.3; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.pf-spark__line.is-dashed { stroke-dasharray: 3 3; opacity: 0.75; }
</style>
