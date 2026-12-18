<script setup lang="ts">
/**
 * 内存视图（参考图 4）：内存使用量面积图 + 构成堆叠条与图例 + 读数（使用中 / 可用 /
 * 已提交 / 已缓存 / 分页缓冲池 / 非分页缓冲池）与规格（速度 / 插槽 / 外形规格 / 类型 / 为硬件保留）。
 *
 * <p>数据来源：memoryUsedMb / memoryTotalMb / cachedBytes / pagefileUsedMb / pagefileTotalMb
 * 与 memory-modules 分区；已压缩 / 已修改 / 缓冲池细分通道未提供，显示「—」。</p>
 */
import { computed } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfHist, PerfInfo, PerfMemModuleRow } from "./usePerfFeed";
import { MISSING, fin, fmtAgo, fmtMb, fmtSpan, fmtCount } from "./format";

const props = withDefaults(defineProps<{
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  memModules?: PerfMemModuleRow[];
}>(), { memModules: () => [] });

const spanText = computed(() => fmtSpan(props.spanSec));
const totalMb = computed(() => (fin(props.info.memoryTotalMb) && props.info.memoryTotalMb > 0 ? props.info.memoryTotalMb : null));
const usedMb = computed(() => (fin(props.info.memoryUsedMb) ? props.info.memoryUsedMb : null));
const totalGb = computed(() => (totalMb.value != null ? totalMb.value / 1024 : null));
const usedGb = computed(() => (usedMb.value != null ? usedMb.value / 1024 : null));
const pct = computed(() => {
  if (fin(props.info.memoryUsage)) return Math.max(0, Math.min(100, props.info.memoryUsage));
  if (totalMb.value && usedMb.value != null) return Math.max(0, Math.min(100, (usedMb.value / totalMb.value) * 100));
  return null;
});

/** 缓存字节 → MB（通道未给为 null） */
const cachedMb = computed(() => (fin(props.info.cachedBytes) && props.info.cachedBytes >= 0 ? props.info.cachedBytes / 1024 / 1024 : null));
/** 可用 = 总量 − 已用（按 Windows「可用」口径含备用页，故这里只给剩余量） */
const freeMb = computed(() => {
  if (totalMb.value == null || usedMb.value == null) return null;
  return Math.max(0, totalMb.value - usedMb.value);
});

/** 内存条汇总：类型 / 速度 / 已用插槽数 / 外形规格 */
const memType = computed(() => String(props.memModules.find(m => m.memoryType)?.memoryType ?? "").trim());
const memSpeed = computed(() => {
  const speeds = props.memModules.map(m => m.speedMhz).filter((v): v is number => fin(v) && v > 0);
  return speeds.length ? Math.max(...speeds) : null;
});
const memForm = computed(() => {
  const slot = String(props.memModules[0]?.slot ?? "");
  if (/sodimm/i.test(slot)) return "SODIMM";
  if (/dimm/i.test(slot)) return "DIMM";
  return MISSING;
});
const model = computed(() => {
  const size = totalGb.value != null ? `${totalGb.value.toFixed(1)} GB` : "";
  return [size, memType.value].filter(Boolean).join(" ");
});

/** 已提交 = 内存已用 + 页面文件已用；上限 = 内存总量 + 页面文件总量（导出值，界面带注释） */
const committed = computed(() => {
  if (usedMb.value == null || totalMb.value == null) return null;
  if (!fin(props.info.pagefileUsedMb) || !fin(props.info.pagefileTotalMb)) return null;
  return {
    usedGb: (usedMb.value + props.info.pagefileUsedMb) / 1024,
    totalGb: (totalMb.value + props.info.pagefileTotalMb) / 1024,
  };
});

/** 堆叠条分段：使用中（深紫）/ 备用（半透）/ 空闲（浅淡） */
const barSegments = computed(() => {
  if (totalMb.value == null || usedMb.value == null) return [];
  const total = totalMb.value;
  const segs: Array<{ key: string; pct: number }> = [];
  const inUse = Math.max(0, Math.min(total, usedMb.value));
  segs.push({ key: "inUse", pct: (inUse / total) * 100 });
  const standby = cachedMb.value != null ? Math.max(0, Math.min(total - inUse, cachedMb.value)) : 0;
  if (standby > 0) segs.push({ key: "standby", pct: (standby / total) * 100 });
  const free = Math.max(0, total - inUse - standby);
  if (free > 0) segs.push({ key: "free", pct: (free / total) * 100 });
  return segs;
});

const legend = computed(() => [
  { key: "inUse", label: "使用中", swatch: "solid", value: fmtMb(usedMb.value) },
  { key: "compressed", label: "已压缩", swatch: "hatch", value: MISSING },
  { key: "modified", label: "已修改", swatch: "mid", value: MISSING },
  { key: "standby", label: "备用", swatch: "soft", value: fmtMb(cachedMb.value) },
  { key: "free", label: "空闲", swatch: "faint", value: fmtMb(freeMb.value) },
]);

const chartSeries = computed<ChartSeries[]>(() => [{ values: props.hist.mem.map(s => s.v), color: "var(--argus-mem)", fill: true }]);
const yMaxText = computed(() => (totalGb.value != null ? `${totalGb.value.toFixed(1)} GB` : ""));

function memTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const v = props.hist.mem[idx]?.v;
  return [ago, `— 使用量 ${fin(v) ? `${(v / 1024).toFixed(1)} GB` : MISSING}`];
}

/** 第一行读数（6 项） */
const stats = computed(() => [
    { title: "使用中 (已压缩)", value: fmtMb(usedMb.value), unit: "", note: "(已压缩 —)" },
    { title: "可用", value: fmtMb(freeMb.value), unit: "", note: "" },
    {
      title: "已提交",
      value: committed.value ? `${committed.value.usedGb.toFixed(1)} / ${committed.value.totalGb.toFixed(1)}` : MISSING,
      unit: committed.value ? "GB" : "",
      note: committed.value ? "内存已用 + 页面文件" : "页面文件未提供",
    },
    { title: "已缓存", value: fmtMb(cachedMb.value), unit: "", note: "" },
    { title: "分页缓冲池", value: MISSING, unit: "", note: "" },
    { title: "非分页缓冲池", value: MISSING, unit: "", note: "" },
]);

/** 第二行规格（5 项，右对齐） */
const specs2 = computed(() => [
    { title: "速度", value: memSpeed.value != null ? fmtCount(memSpeed.value) : MISSING, unit: memSpeed.value != null ? "MT/s" : "" },
    { title: "已使用的插槽", value: props.memModules.length ? String(props.memModules.length) : MISSING, unit: props.memModules.length ? "条" : "" },
    { title: "外形规格", value: memForm.value, unit: "" },
    { title: "类型", value: memType.value || MISSING, unit: "" },
    { title: "为硬件保留", value: MISSING, unit: "" },
]);
</script>

<template>
  <div class="pv mem-view">
    <PerfHead title="内存" :model="model" />

    <!-- 内存使用量面积图 -->
    <div class="pv-frame mem-chart" :style="{ '--tone': 'var(--argus-mem)' }">
      <div class="pv-frame__cap">
        <span class="pv-frame__label">内存使用量</span>
        <span class="pv-frame__value">
          {{ usedGb != null ? usedGb.toFixed(1) : MISSING }}<small v-if="usedGb != null">GB</small>
          <small v-if="totalGb != null">/ {{ totalGb.toFixed(1) }} GB（{{ pct != null ? Math.round(pct) : MISSING }}%）</small>
        </span>
      </div>
      <div class="pv-plot">
        <span v-if="yMaxText" class="pv-frame__ymax">{{ yMaxText }}</span>
        <PerfChart
          :series="chartSeries"
          :max="totalMb"
          :height="190"
          :tooltip="memTip"
          aria-label="内存使用量曲线"
        />
      </div>
      <div class="pv-frame__axis">
        <span>{{ spanText }}</span>
        <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-mem)' }"></i>内存使用量</span></span>
      </div>
    </div>

    <!-- 构成堆叠条 + 图例 -->
    <div class="mem-bar" role="img" :aria-label="`内存构成：使用中 ${fmtMb(usedMb)}，空闲 ${fmtMb(freeMb)}`">
      <template v-if="barSegments.length">
        <i v-for="seg in barSegments" :key="seg.key" :class="`mem-bar__seg mem-bar__seg--${seg.key}`" :style="{ width: `${seg.pct}%` }" />
      </template>
      <i v-else class="mem-bar__seg mem-bar__seg--empty" style="width: 100%" />
    </div>
    <ul class="mem-legend">
      <li v-for="l in legend" :key="l.key">
        <i :class="`mem-swatch mem-swatch--${l.swatch}`"></i>
        <span class="mem-legend__label">{{ l.label }}</span>
        <b>{{ l.value }}</b>
      </li>
    </ul>

    <!-- 第一行读数 -->
    <div class="pv-stats mem-stats">
      <div class="pv-figures mem-figures">
        <div v-for="s in stats" :key="s.title" class="pv-stat">
          <span class="pv-stat__title">{{ s.title }}</span>
          <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></span>
          <span v-if="s.note" class="pv-stat__note">{{ s.note }}</span>
        </div>
      </div>
    </div>

    <!-- 第二行规格（右对齐） -->
    <div class="mem-specs">
      <div v-for="s in specs2" :key="s.title" class="pv-stat">
        <span class="pv-stat__title">{{ s.title }}</span>
        <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></span>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

.mem-chart { margin-bottom: 14px; }

/* 构成堆叠条 */
.mem-bar {
  display: flex;
  width: 100%;
  height: 16px;
  border: 1px solid var(--argus-stroke);
  border-radius: 4px;
  overflow: hidden;
  background: var(--argus-hover);
}
.mem-bar__seg { display: block; height: 100%; min-width: 0; transition: width 0.3s ease; }
.mem-bar__seg--inUse { background: var(--argus-mem); }
.mem-bar__seg--standby { background: color-mix(in srgb, var(--argus-mem) 46%, transparent); }
.mem-bar__seg--free { background: color-mix(in srgb, var(--argus-mem) 12%, transparent); }
.mem-bar__seg--empty { background: var(--argus-hover); }

.mem-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 22px;
  margin: 9px 0 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--argus-ink-2);
}
.mem-legend li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.mem-legend b { font-weight: 500; color: var(--argus-ink); font-variant-numeric: tabular-nums; }
.mem-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; border: 1px solid var(--argus-stroke-strong); }
.mem-swatch--solid { background: var(--argus-mem); border-color: transparent; }
.mem-swatch--hatch { background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--argus-mem) 55%, transparent) 0 2px, transparent 2px 4px); }
.mem-swatch--mid { background: color-mix(in srgb, var(--argus-mem) 62%, transparent); border-color: transparent; }
.mem-swatch--soft { background: color-mix(in srgb, var(--argus-mem) 38%, transparent); border-color: transparent; }
.mem-swatch--faint { background: color-mix(in srgb, var(--argus-mem) 12%, transparent); }

.mem-stats { margin-top: 18px; }
.mem-figures { grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); }

.mem-specs {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 14px 30px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--argus-stroke);
}
.mem-specs .pv-stat { flex: 0 0 auto; }

@container pf (max-width: 620px) {
  .mem-specs { justify-content: flex-start; }
}
</style>
