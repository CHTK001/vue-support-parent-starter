<script setup lang="ts">
/**
 * GPU 视图（参考图 8–9）：视图切换（智能显示 / 网格 / 焦点 / 列表）+ 2×2 引擎与显存曲线 +
 * 利用率 / 显存 / 温度 / 驱动等读数。
 *
 * <p>数据来源：perf 性能扩展快照的 gpus（利用率 / 专用与共享显存已用 / 驱动版本与日期 /
 * 各引擎利用率）与 gpus 分区（GpuRowVO：显存总量 / 温度 / 功耗）；引擎与显存曲线取采样缓冲；
 * 通道未提供时（核心频率 / 显存频率 / 温度 / 功耗等）显示「—」。</p>
 */
import { computed, ref } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfGpuDetail, PerfGpuRow, PerfHist, PerfInfo, PerfSample, PerfSnapshot } from "./usePerfFeed";
import { MISSING, clamp, fin, fmt1, fmtAgo, fmtCount, fmtSpan } from "./format";

const props = withDefaults(defineProps<{
  gpu: PerfGpuRow;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  gpuError?: string;
  /** perf 性能扩展快照（GPU 引擎 / 显存已用 / 驱动日期） */
  snap?: PerfSnapshot | null;
}>(), { gpuError: "", snap: null });

type GpuView = "smart" | "grid" | "focus" | "list";
const view = ref<GpuView>("grid");

const GB = 1024 * 1024 * 1024;
const spanText = computed(() => fmtSpan(props.spanSec));
/** perf 快照里当前 GPU 的明细（通道不支持时为 null） */
const detail = computed<PerfGpuDetail | null>(() => props.snap?.gpus?.[props.index] ?? null);
const model = computed(() => String(detail.value?.name || props.gpu.name || props.info.gpu || "").trim());
const usage = computed(() => {
  if (fin(detail.value?.usagePercent)) return clamp(detail.value!.usagePercent!);
  return fin(props.gpu.usage) ? clamp(props.gpu.usage) : null;
});
const temperature = computed(() => {
  if (fin(detail.value?.temperatureC)) return detail.value!.temperatureC!;
  return fin(props.gpu.temperatureC) ? props.gpu.temperatureC : null;
});
const powerW = computed(() => {
  if (fin(detail.value?.powerW)) return detail.value!.powerW!;
  return fin(props.gpu.powerW) ? props.gpu.powerW : null;
});

/** 专用显存（GB）：总量优先取快照 memoryTotal（nvidia-smi / amdgpu），回落 gpus 分区的 memoryTotal；已用取快照的 memoryUsed（字节） */
const vram = computed(() => {
  const totalBytes = fin(detail.value?.memoryTotal) && detail.value!.memoryTotal! > 0
    ? detail.value!.memoryTotal!
    : (fin(props.gpu.memoryTotal) && props.gpu.memoryTotal > 0 ? props.gpu.memoryTotal : null);
  const total = totalBytes != null ? totalBytes / GB : null;
  const usedBytes = fin(detail.value?.memoryUsed) && detail.value!.memoryUsed! >= 0
    ? detail.value!.memoryUsed!
    : (fin(props.gpu.memoryUsed) && props.gpu.memoryUsed >= 0 ? props.gpu.memoryUsed : null);
  const used = usedBytes != null ? usedBytes / GB : null;
  return { total, used };
});
/** 共享显存（GB）：快照的 sharedUsed（字节） */
const shared = computed(() => (fin(detail.value?.sharedUsed) && detail.value!.sharedUsed! >= 0 ? detail.value!.sharedUsed! / GB : null));

const utilSeries = computed<ChartSeries[]>(() => [{ values: props.hist.gpu.map(s => s.v), color: "var(--argus-gpu)", fill: true }]);
const hasUtil = computed(() => props.hist.gpu.some(s => s.v != null));

function agoAt(idx: number): string {
  const times = props.hist.times;
  return times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
}
function utilTip(idx: number): string[] {
  const v = props.hist.gpu[idx]?.v;
  return [agoAt(idx), `— 利用率 ${fin(v) ? `${Math.round(clamp(v))}%` : MISSING}`];
}

/** 字节曲线 → GB 数值曲线 */
function toGbSeries(list: PerfSample[]): Array<number | null> {
  return list.map(s => (fin(s.v) ? s.v / GB : null));
}
const vramSeries = computed<ChartSeries[]>(() => [{ values: toGbSeries(props.hist.gpuDedicated), color: "var(--argus-gpu)", fill: true }]);
const sharedSeries = computed<ChartSeries[]>(() => [{ values: toGbSeries(props.hist.gpuShared), color: "var(--argus-gpu)", fill: true }]);
const hasVram = computed(() => props.hist.gpuDedicated.some(s => s.v != null));
const hasShared = computed(() => props.hist.gpuShared.some(s => s.v != null));

function vramTip(idx: number): string[] {
  const v = props.hist.gpuDedicated[idx]?.v;
  return [agoAt(idx), `— 专用 GPU 内存 ${fin(v) ? `${(v / GB).toFixed(2)} GB` : MISSING}`];
}
function sharedTip(idx: number): string[] {
  const v = props.hist.gpuShared[idx]?.v;
  return [agoAt(idx), `— 共享 GPU 内存 ${fin(v) ? `${(v / GB).toFixed(2)} GB` : MISSING}`];
}

interface GpuFrame {
  key: string;
  label: string;
  value: string;
  note: string;
  hasData: boolean;
  series?: ChartSeries[];
  max?: number | null;
  tip?: (idx: number) => string[];
  legend?: string;
}

/** 图表区四帧：引擎利用率 / 专用显存 / 共享显存 / 温度（有采样历史才画曲线） */
const frames = computed<GpuFrame[]>(() => [
  {
    key: "engine", label: "引擎利用率", value: usage.value != null ? `${Math.round(usage.value)}%` : MISSING,
    note: "通道未提供引擎利用率", hasData: hasUtil.value, series: utilSeries.value, max: 100, tip: utilTip, legend: "引擎利用率",
  },
  {
    key: "vram", label: "专用 GPU 内存",
    value: vram.value.used != null ? `${vram.value.used.toFixed(2)} GB` : MISSING,
    note: "通道未提供显存曲线", hasData: hasVram.value, series: vramSeries.value, max: null, tip: vramTip, legend: "专用 GPU 内存",
  },
  {
    key: "shared", label: "共享 GPU 内存",
    value: shared.value != null ? `${shared.value.toFixed(2)} GB` : MISSING,
    note: "通道未提供共享显存", hasData: hasShared.value, series: sharedSeries.value, max: null, tip: sharedTip, legend: "共享 GPU 内存",
  },
  {
    key: "temp", label: "GPU 温度", value: temperature.value != null ? `${Math.round(temperature.value)} °C` : MISSING,
    note: "通道未提供温度曲线", hasData: false,
  },
]);
const visibleFrames = computed(() => (view.value === "smart" ? frames.value.filter(f => f.hasData || f.value !== MISSING) : frames.value));

/** 引擎明细（快照的 engines：类型 + 利用率），列表模式与「引擎」读数用 */
const engines = computed<Array<{ name: string; util: number | null }>>(() => (detail.value?.engines ?? [])
  .map(e => ({ name: String(e?.type ?? "").trim(), util: fin(e?.utilization) ? e!.utilization! : null }))
  .filter(e => e.name));
const busiestEngine = computed(() => {
  let best: { name: string; util: number } | null = null;
  for (const e of engines.value) {
    if (e.util != null && (!best || e.util > best.util)) best = { name: e.name, util: e.util };
  }
  return best;
});

const stats = computed(() => {
  const g = props.gpu;
  const d = detail.value;
  const v = vram.value;
  const busiest = busiestEngine.value;
  const coreFreq = fin(d?.coreFreqMhz) && d!.coreFreqMhz! > 0 ? Math.round(d!.coreFreqMhz!) : null;
  const memFreq = fin(d?.memFreqMhz) && d!.memFreqMhz! > 0 ? Math.round(d!.memFreqMhz!) : null;
  const maxCore = fin(d?.maxCoreFreqMhz) && d!.maxCoreFreqMhz! > 0 ? Math.round(d!.maxCoreFreqMhz!) : null;
  const powerLimit = fin(d?.powerLimitW) && d!.powerLimitW! > 0 ? fmt1(d!.powerLimitW) : null;
  const maxTemp = fin(d?.maxTemperatureC) && d!.maxTemperatureC! > 0 ? String(Math.round(d!.maxTemperatureC!)) : null;
  const fan = fin(d?.fanPercent) && d!.fanPercent! >= 0 ? Math.round(d!.fanPercent!) : null;
  return [
    { title: "利用率", value: usage.value != null ? String(Math.round(usage.value)) : MISSING, unit: usage.value != null ? "%" : "", note: "进程引擎计数" },
    { title: "核心频率", value: coreFreq != null ? String(coreFreq) : MISSING, unit: coreFreq != null ? "MHz" : "", note: coreFreq != null ? "nvidia-smi / 设备驱动" : "通道未提供" },
    { title: "专用 GPU 内存", value: v.used != null && v.total != null ? `${v.used.toFixed(2)} / ${v.total.toFixed(1)}` : (v.used != null ? v.used.toFixed(2) : (v.total != null ? v.total.toFixed(1) : MISSING)), unit: v.used != null || v.total != null ? "GB" : "", note: "" },
    { title: "显存频率", value: memFreq != null ? String(memFreq) : MISSING, unit: memFreq != null ? "MHz" : "", note: memFreq != null ? "nvidia-smi / 设备驱动" : "通道未提供" },
    { title: "共享 GPU 内存", value: shared.value != null ? shared.value.toFixed(2) : MISSING, unit: shared.value != null ? "GB" : "", note: "" },
    { title: "功耗", value: powerW.value != null ? fmt1(powerW.value) : MISSING, unit: powerW.value != null ? "W" : "", note: powerW.value != null ? "" : "需厂商驱动 / nvidia-smi" },
    { title: "GPU 温度", value: temperature.value != null ? String(Math.round(temperature.value)) : MISSING, unit: temperature.value != null ? "°C" : "", note: fan != null ? `风扇 ${fan}%` : "" },
    { title: "驱动版本", value: String(d?.driverVersion || g.driverVersion || "").trim() || MISSING, unit: "", note: "" },
    { title: "驱动日期", value: String(d?.driverDate ?? "").trim() || MISSING, unit: "", note: "" },
    { title: "DirectX 版本", value: String(d?.directXVersion ?? "").trim() || MISSING, unit: "", note: "" },
    { title: "功耗上限", value: powerLimit ?? MISSING, unit: powerLimit != null ? "W" : "", note: "" },
    { title: "最高温度", value: maxTemp ?? MISSING, unit: maxTemp != null ? "°C" : "", note: "" },
    { title: "引擎", value: busiest ? busiest.name : MISSING, unit: "", note: busiest ? `${Math.round(busiest.util)}% · 共 ${engines.value.length} 个` : "" },
    { title: "最高核心频率", value: maxCore != null ? String(maxCore) : MISSING, unit: maxCore != null ? "MHz" : "", note: "" },
  ];
});
</script>

<template>
  <div class="pv gpu-view" :data-view="view">
    <PerfHead :title="`GPU ${index}`" :model="model" />

    <!-- 视图切换（图 8 顶部控件：智能显示 ▾ | 网格 | 焦点 | 列表） -->
    <div class="gpu-views">
      <button type="button" class="gpu-views__smart" :class="{ 'is-on': view === 'smart' }" :aria-pressed="view === 'smart'" title="只显示有数据的图表" @click="view = 'smart'">
        智能显示
        <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      <div class="pv-tabs" role="group" aria-label="GPU 图表视图">
        <button type="button" class="pv-tabs__btn" :class="{ 'is-on': view === 'grid' }" :aria-pressed="view === 'grid'" @click="view = 'grid'">网格</button>
        <button type="button" class="pv-tabs__btn" :class="{ 'is-on': view === 'focus' }" :aria-pressed="view === 'focus'" @click="view = 'focus'">焦点</button>
        <button type="button" class="pv-tabs__btn" :class="{ 'is-on': view === 'list' }" :aria-pressed="view === 'list'" @click="view = 'list'">列表</button>
      </div>
    </div>

    <!-- 网格 / 智能显示 -->
    <div v-if="view === 'grid' || view === 'smart'" class="gpu-grid" :class="{ 'is-smart': view === 'smart' }">
      <div v-for="f in visibleFrames" :key="f.key" class="pv-frame gpu-frame" :style="{ '--tone': 'var(--argus-gpu)' }">
        <div class="pv-frame__cap">
          <span class="pv-frame__label">{{ f.label }}</span>
          <span class="pv-frame__value">{{ f.value }}</span>
        </div>
        <template v-if="f.hasData && f.series">
          <div class="pv-plot">
            <span v-if="f.max" class="pv-frame__ymax">{{ f.max }}%</span>
            <PerfChart :series="f.series" :times="hist.times" :max="f.max ?? null" :height="118" :tooltip="f.tip" :aria-label="`${f.label}曲线`" />
          </div>
          <div class="pv-frame__axis">
            <span>{{ spanText }}</span>
            <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-gpu)' }"></i>{{ f.legend }}</span></span>
          </div>
        </template>
        <p v-else class="pv-empty">{{ f.note }}</p>
      </div>
      <p v-if="view === 'smart' && !visibleFrames.length" class="pv-empty gpu-empty">通道未提供 GPU 引擎与显存明细</p>
    </div>

    <!-- 焦点 -->
    <div v-else-if="view === 'focus'" class="pv-frame gpu-focus" :style="{ '--tone': 'var(--argus-gpu)' }">
      <div class="pv-frame__cap">
        <span class="pv-frame__label">引擎利用率</span>
        <span class="pv-frame__value">{{ usage != null ? Math.round(usage) : MISSING }}<small v-if="usage != null">%</small></span>
      </div>
      <div class="pv-plot">
        <span class="pv-frame__ymax">100%</span>
        <PerfChart :series="utilSeries" :times="hist.times" :max="100" :height="220" :tooltip="utilTip" aria-label="GPU 引擎利用率曲线（焦点）" />
      </div>
      <div class="pv-frame__axis">
        <span>{{ spanText }}</span>
        <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-gpu)' }"></i>引擎利用率</span></span>
      </div>
    </div>

    <!-- 列表：引擎明细（快照的 GPUEngine 计数器：按引擎类型汇总） -->
    <div v-else class="pv-frame gpu-list" :style="{ '--tone': 'var(--argus-gpu)' }">
      <div class="pv-frame__cap">
        <span class="pv-frame__label">引擎</span>
        <span class="pv-frame__value">{{ engines.length ? fmtCount(engines.length) : MISSING }}</span>
      </div>
      <div v-if="engines.length" class="gpu-list__table">
        <div class="gpu-list__head"><span>引擎</span><span>利用率</span></div>
        <div v-for="e in engines" :key="e.name" class="gpu-list__row"><span>{{ e.name }}</span><span>{{ e.util != null ? `${Math.round(e.util)}%` : MISSING }}</span></div>
      </div>
      <p v-else class="pv-empty gpu-empty">通道未提供 GPU 引擎列表</p>
    </div>

    <p v-if="gpuError" class="pv-note">GPU 分区：{{ gpuError }}</p>

    <!-- 读数（14 项） -->
    <div class="pv-stats">
      <div class="pv-figures gpu-figures">
        <div v-for="s in stats" :key="s.title" class="pv-stat">
          <span class="pv-stat__title">{{ s.title }}</span>
          <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit && s.value !== MISSING">{{ s.unit }}</small></span>
          <span v-if="s.note" class="pv-stat__note">{{ s.note }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

.gpu-views {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.gpu-views__smart {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--argus-stroke);
  border-radius: 8px;
  background: var(--argus-layer);
  color: var(--argus-ink-2);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.gpu-views__smart:hover { background: var(--argus-hover); color: var(--argus-ink); }
.gpu-views__smart.is-on {
  border-color: var(--argus-stroke-strong);
  background: var(--argus-layer-strong);
  color: var(--argus-ink);
  font-weight: 600;
}

.gpu-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 14px;
}
.gpu-grid.is-smart { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
.gpu-frame, .gpu-focus, .gpu-list { min-width: 0; }
.gpu-empty { min-height: 118px; margin: 0; }
.gpu-figures { grid-template-columns: repeat(auto-fill, minmax(126px, 1fr)); }

.gpu-list__table { min-width: 0; }
.gpu-list__head, .gpu-list__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 120px;
  gap: 10px;
  padding: 5px 8px;
  font-size: 12px;
}
.gpu-list__head { color: var(--argus-ink-2); font-weight: 600; border-bottom: 1px solid var(--argus-stroke); }
.gpu-list__row { border-bottom: 1px solid var(--argus-stroke); }
.gpu-list__head span:last-child, .gpu-list__row span:last-child { text-align: right; font-variant-numeric: tabular-nums; }

@container pf (max-width: 620px) {
  .gpu-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
