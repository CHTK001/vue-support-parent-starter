<script setup lang="ts">
/**
 * GPU 视图（参考图 8–9）：视图切换（智能显示 / 网格 / 焦点 / 列表）+ 2×2 引擎与显存曲线 +
 * 利用率 / 显存 / 温度 / 驱动等读数。
 *
 * <p>数据来源：gpus 分区（GpuRowVO）与实时画像的 gpuPercent / gpuTempC / gpuPowerW / gpu；
 * 引擎明细、显存频率、驱动日期等通道未提供时显示「—」。</p>
 */
import { computed, ref } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfGpuRow, PerfHist, PerfInfo } from "./usePerfFeed";
import { MISSING, clamp, fin, fmt1, fmtAgo, fmtCount, fmtSpan } from "./format";

const props = withDefaults(defineProps<{
  gpu: PerfGpuRow;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  gpuError?: string;
}>(), { gpuError: "" });

type GpuView = "smart" | "grid" | "focus" | "list";
const view = ref<GpuView>("grid");

const spanText = computed(() => fmtSpan(props.spanSec));
const model = computed(() => String(props.gpu.name || props.info.gpu || "").trim());
const usage = computed(() => (fin(props.gpu.usage) ? clamp(props.gpu.usage) : null));
const temperature = computed(() => (fin(props.gpu.temperatureC) ? props.gpu.temperatureC : null));
const powerW = computed(() => (fin(props.gpu.powerW) ? props.gpu.powerW : null));

/** 专用显存（字节 → GB，一位小数） */
const vram = computed(() => {
  const total = fin(props.gpu.memoryTotal) && props.gpu.memoryTotal > 0 ? props.gpu.memoryTotal / 1024 / 1024 / 1024 : null;
  const used = fin(props.gpu.memoryUsed) && props.gpu.memoryUsed >= 0 ? props.gpu.memoryUsed / 1024 / 1024 / 1024 : null;
  return { total, used };
});

const utilSeries = computed<ChartSeries[]>(() => [{ values: props.hist.gpu.map(s => s.v), color: "var(--argus-gpu)", fill: true }]);
const hasUtil = computed(() => props.hist.gpu.some(s => s.v != null));

function utilTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const v = props.hist.gpu[idx]?.v;
  return [ago, `— 利用率 ${fin(v) ? `${Math.round(clamp(v))}%` : MISSING}`];
}

/** 图表区四帧：只有引擎利用率有真实曲线，其余通道未提供 */
const frames = computed(() => [
  { key: "engine", label: "引擎利用率", value: usage.value != null ? `${Math.round(usage.value)}%` : MISSING, note: "", hasData: hasUtil.value },
  { key: "vram", label: "专用 GPU 内存", value: vram.value.total != null ? `${vram.value.total.toFixed(1)} GB` : MISSING, note: "通道未提供显存曲线", hasData: false },
  { key: "shared", label: "共享 GPU 内存", value: MISSING, note: "通道未提供共享显存", hasData: false },
  { key: "temp", label: "GPU 温度", value: temperature.value != null ? `${Math.round(temperature.value)} °C` : MISSING, note: "通道未提供温度曲线", hasData: false },
]);
const visibleFrames = computed(() => (view.value === "smart" ? frames.value.filter(f => f.hasData || f.value !== MISSING) : frames.value));

const stats = computed(() => {
  const g = props.gpu;
  const v = vram.value;
  return [
    { title: "利用率", value: usage.value != null ? String(Math.round(usage.value)) : MISSING, unit: usage.value != null ? "%" : "", note: "进程引擎计数" },
    { title: "核心频率", value: MISSING, unit: "MHz", note: "" },
    { title: "专用 GPU 内存", value: v.used != null && v.total != null ? `${v.used.toFixed(1)} / ${v.total.toFixed(1)}` : (v.total != null ? v.total.toFixed(1) : MISSING), unit: v.total != null ? "GB" : "", note: "" },
    { title: "显存频率", value: MISSING, unit: "MHz", note: "" },
    { title: "共享 GPU 内存", value: MISSING, unit: "GB", note: "" },
    { title: "功耗", value: powerW.value != null ? fmt1(powerW.value) : MISSING, unit: powerW.value != null ? "W" : "", note: powerW.value != null ? "" : "需厂商 SDK" },
    { title: "GPU 温度", value: temperature.value != null ? String(Math.round(temperature.value)) : MISSING, unit: temperature.value != null ? "°C" : "", note: "" },
    { title: "驱动版本", value: String(g.driverVersion ?? "").trim() || MISSING, unit: "", note: "" },
    { title: "驱动日期", value: MISSING, unit: "", note: "" },
    { title: "DirectX 版本", value: MISSING, unit: "", note: "" },
    { title: "功耗上限", value: MISSING, unit: "W", note: "" },
    { title: "最高温度", value: MISSING, unit: "°C", note: "" },
    { title: "引擎", value: MISSING, unit: "", note: "" },
    { title: "最高核心频率", value: MISSING, unit: "MHz", note: "" },
  ];
});

/** 列表模式：引擎表（后端未提供引擎明细） */
const engines = computed<Array<{ name: string; util: number | null }>>(() => []);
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
        <template v-if="f.key === 'engine'">
          <div class="pv-plot">
            <span class="pv-frame__ymax">100%</span>
            <PerfChart :series="utilSeries" :max="100" :height="118" :tooltip="utilTip" aria-label="GPU 引擎利用率曲线" />
          </div>
          <div class="pv-frame__axis">
            <span>{{ spanText }}</span>
            <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-gpu)' }"></i>引擎利用率</span></span>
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
        <PerfChart :series="utilSeries" :max="100" :height="220" :tooltip="utilTip" aria-label="GPU 引擎利用率曲线（焦点）" />
      </div>
      <div class="pv-frame__axis">
        <span>{{ spanText }}</span>
        <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-gpu)' }"></i>引擎利用率</span></span>
      </div>
    </div>

    <!-- 列表：引擎明细 -->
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
