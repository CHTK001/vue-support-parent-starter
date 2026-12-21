<script setup lang="ts">
/**
 * CPU 视图（参考图 1–3）：多核网格 / 整体视图 + 读数与规格；「详情」为处理器信息、
 * 温度与功耗曲线、内部传感器。
 *
 * <p>数据来源：实时画像的 cpuPercent / cpuCoreUsage / cpuFreqMhz / cpuTempC 等字段，
 * 曲线取采样环形缓冲；通道没有的字段（功耗、缓存、内部传感器等）显示「—」。</p>
 */
import { computed, ref } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries, DevicePage } from "./types";
import type { PerfCpuDetail, PerfHist, PerfInfo, PerfSensorRow, PerfSnapshot } from "./usePerfFeed";
import {
  MISSING,
  baseMhzOf,
  clamp,
  cpuVendorOf,
  fin,
  fmt1,
  fmtAgo,
  fmtCount,
  fmtGhz,
  fmtSpan,
  fmtUptimeClock,
} from "./format";

const props = withDefaults(defineProps<{
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  sensors?: PerfSensorRow[];
  /** perf 性能扩展快照（CPU 规格 / 内核时间 / 每核内核时间） */
  snap?: PerfSnapshot | null;
}>(), { sensors: () => [], snap: null });

const page = ref<DevicePage>("overview");
/** 多核视图（按逻辑处理器铺小图）/ 整体视图（单条总利用率曲线）—— 对应图 3 的右键菜单 */
const cpuMode = ref<"logical" | "overall">("logical");
const menu = ref<{ x: number; y: number } | null>(null);
/** 图 3 右键菜单「显示内核时间」：开启后整体 / 每核曲线叠加内核时间虚线 */
const showKernel = ref(false);

/** perf 快照的处理器详情（通道不支持时为 null） */
const cpu = computed<PerfCpuDetail | null>(() => props.snap?.cpu ?? null);

const spanText = computed(() => fmtSpan(props.spanSec));
const cpuName = computed(() => String(props.info.cpuName ?? "").trim());
const freqText = computed(() => (fin(props.info.cpuFreqMhz) && props.info.cpuFreqMhz > 0 ? fmtGhz(props.info.cpuFreqMhz) : ""));

/** 每核占用（0-100）：perf 快照的 coreUsage 优先，其次画像的 cpuCoreUsage；都没有时为空数组 */
const coreValues = computed<number[]>(() => {
  const fromSnap = cpu.value?.coreUsage;
  const list = Array.isArray(fromSnap) && fromSnap.length ? fromSnap : props.info.cpuCoreUsage;
  if (!Array.isArray(list) || !list.length) return [];
  return list.map(v => clamp(Number(v) || 0));
});
/** 内核时间是否有可用采样（决定菜单项是否可点、是否画出虚线） */
const hasKernel = computed(() => {
  if (fin(cpu.value?.kernelPercent)) return true;
  return props.hist.kernel.some(s => s.v != null);
});
/** 没有每核读数时退回整体视图 */
const effectiveMode = computed<"logical" | "overall">(() => (coreValues.value.length ? cpuMode.value : "overall"));

function agoOf(idx: number): string {
  const times = props.hist.times;
  if (!times.length) return "";
  const i = Math.max(0, Math.min(times.length - 1, idx));
  return fmtAgo((times[times.length - 1] - times[i]) / 1000);
}

function overallSeries(): ChartSeries[] {
  const list: ChartSeries[] = [{ values: props.hist.cpu.map(s => s.v), color: "var(--argus-cpu)", fill: true }];
  if (showKernel.value && hasKernel.value) {
    list.push({ values: props.hist.kernel.map(s => s.v), color: "var(--argus-danger)", dashed: true });
  }
  return list;
}
function coreSeries(idx: number): ChartSeries[] {
  const list: ChartSeries[] = [{ values: (props.hist.core[idx] ?? []).map(s => s.v), color: "var(--argus-cpu)", fill: true }];
  const k = props.hist.coreKernel[idx] ?? [];
  if (showKernel.value && k.some(s => s.v != null)) {
    list.push({ values: k.map(s => s.v), color: "var(--argus-danger)", dashed: true });
  }
  return list;
}
function overallTip(idx: number): string[] {
  const v = props.hist.cpu[idx]?.v;
  const lines = [agoOf(idx), `— 总利用率 ${fin(v) ? `${Math.round(clamp(v))}%` : MISSING}`];
  if (showKernel.value && hasKernel.value) {
    const k = props.hist.kernel[idx]?.v;
    lines.push(`-- 内核时间 ${fin(k) ? `${Math.round(clamp(k))}%` : MISSING}`);
  }
  return lines;
}
function coreTip(idx: number): (i: number) => string[] {
  return (i: number) => {
    const v = props.hist.core[i]?.[idx]?.v;
    const lines = [agoOf(idx), `— 核心 ${i}  ${fin(v) ? `${Math.round(clamp(v))}%` : MISSING}`];
    if (showKernel.value) {
      const k = props.hist.coreKernel[i]?.[idx]?.v;
      if (fin(k)) lines.push(`-- 内核时间 ${Math.round(clamp(k))}%`);
    }
    return lines;
  };
}

function openMenu(e: MouseEvent): void {
  menu.value = { x: e.clientX, y: e.clientY };
}
function setMode(m: "logical" | "overall"): void {
  cpuMode.value = m;
  menu.value = null;
}

/** 概览读数（顺序对齐截图：利用率 / 速度 / 温度 / 功耗 / 进程 / 线程 / 句柄 / 正常运行时间） */
interface Stat {
  title: string;
  value: string;
  unit?: string;
  small?: string;
  note?: string;
}
const stats = computed<Stat[]>(() => {
  const i = props.info;
  const up = fmtUptimeClock(i.uptimeSec);
  return [
    { title: "利用率", value: fin(i.cpuPercent) ? String(Math.round(clamp(i.cpuPercent))) : MISSING, unit: fin(i.cpuPercent) ? "%" : "" },
    { title: "速度", value: fin(i.cpuFreqMhz) && i.cpuFreqMhz > 0 ? (i.cpuFreqMhz / 1000).toFixed(2) : MISSING, unit: fin(i.cpuFreqMhz) && i.cpuFreqMhz > 0 ? "GHz" : "" },
    { title: "温度", value: fin(i.cpuTempC) ? String(Math.round(i.cpuTempC)) : MISSING, unit: fin(i.cpuTempC) ? "°C" : "" },
    { title: "功耗", value: fin(i.cpuPowerW) ? fmt1(i.cpuPowerW) : MISSING, unit: fin(i.cpuPowerW) ? "W" : "" },
    { title: "进程", value: fmtCount(i.processCount) },
    { title: "线程", value: fmtCount(i.threadCount) },
    { title: "句柄", value: fmtCount(i.handleCount) },
    { title: "正常运行时间", value: up.head, small: up.small || undefined },
  ];
});

/** 缓存容量（KB）→ "160 KB" / "1.0 MB"（对齐任务管理器口径） */
function fmtCacheKb(kb: unknown): string {
  if (!fin(kb) || kb <= 0) return MISSING;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

/** 概览规格（右侧两列：标签列 + 数值列，对齐 Argus `info_list`）；优先取 perf 快照的处理器规格 */
const specs = computed(() => {
  const i = props.info;
  const c = cpu.value;
  const base = fin(c?.baseMhz) && c.baseMhz > 0 ? c.baseMhz : baseMhzOf(i.cpuName);
  return [
    { label: "基准速度", value: base ? fmtGhz(base) : MISSING },
    { label: "插槽", value: fin(c?.sockets) ? String(c.sockets) : MISSING },
    { label: "内核", value: fin(c?.physicalCores) ? String(c.physicalCores) : MISSING },
    { label: "逻辑处理器", value: fin(c?.logicalCores) ? String(c.logicalCores) : (fin(i.cpuCores) && i.cpuCores > 0 ? String(i.cpuCores) : MISSING) },
    { label: "虚拟化", value: typeof c?.virtualization === "boolean" ? (c.virtualization ? "已启用" : "未启用") : MISSING },
    { label: "L1 缓存", value: fmtCacheKb(c?.l1Kb) },
    { label: "L2 缓存", value: fmtCacheKb(c?.l2Kb) },
    { label: "L3 缓存", value: fmtCacheKb(c?.l3Kb) },
    { label: "温度上限", value: fin(c?.temperatureLimitC) ? `${Math.round(c.temperatureLimitC)} °C` : MISSING },
  ];
});

/* ---- 详情页 ---- */

const processRows = computed(() => {
  const c = cpu.value;
  const vendor = String(c?.vendor ?? "").trim() || cpuVendorOf(props.info.cpuName);
  const fms = [c?.family, c?.model, c?.stepping].every(v => String(v ?? "").trim()) ? `${c!.family} / ${c!.model} / ${c!.stepping}` : MISSING;
  const coreTemps = Array.isArray(c?.coreTempsC) ? c!.coreTempsC!.filter(v => fin(v)) : [];
  const coreSensorText = coreTemps.length ? `${coreTemps.map(v => Math.round(Number(v))).join(" / ")} °C` : MISSING;
  const flags = Array.isArray(c?.instructionSets) ? c!.instructionSets! : [];
  const isa = flags.length ? flags.join(" · ") : MISSING;
  const tempSource = fin(c?.temperatureC)
    ? "硬件传感器（hwmon / 内核驱动）"
    : (fin(props.info.cpuTempC) ? "ACPI 热区（WMI）" : "未检测到");
  return [
    { label: "厂商", value: vendor.toUpperCase() === "GENUINEINTEL" ? "GenuineIntel（Intel）" : vendor },
    { label: "家族 / 型号 / 步进", value: fms },
    { label: "微码版本", value: String(c?.microcode ?? "").trim() || MISSING },
    { label: "温度来源", value: tempSource },
    { label: "内核传感器", value: coreSensorText },
    { label: "指令集", value: isa },
  ];
});

const tempSeries = computed<ChartSeries[]>(() => [{ values: props.hist.temp.map(s => s.v), color: "var(--argus-cpu)", fill: true }]);
const tempLatest = computed(() => (fin(props.info.cpuTempC) ? `${Math.round(props.info.cpuTempC)} °C` : MISSING));
const tempRange = computed(() => {
  const list = props.hist.temp.map(s => s.v).filter((v): v is number => fin(v));
  if (!list.length) return "暂无采样";
  const lo = Math.min(...list);
  const hi = Math.max(...list);
  return `最近 ${spanText.value}: ${Math.round(lo)} - ${Math.round(hi)} °C`;
});
function tempTip(idx: number): string[] {
  const v = props.hist.temp[idx]?.v;
  return [agoOf(idx), `— 温度 ${fin(v) ? `${Math.round(v)} °C` : MISSING}`];
}

/** 内部传感器分组（图 2）：PL1/PL2/VID/Ring 频率等由 RAPL / hwmon / MSR 级采集提供，取不到显示「—」 */
function fmtWindowMs(ms: unknown): string {
  if (!fin(ms) || Number(ms) <= 0) return MISSING;
  const v = Number(ms);
  return v >= 1000 ? `${Math.round((v / 1000) * 10) / 10} s` : `${Math.round(v)} ms`;
}
const sensorGroups = computed(() => {
  const c = cpu.value;
  const base = fin(c?.baseMhz) && c.baseMhz > 0 ? c.baseMhz : baseMhzOf(props.info.cpuName);
  const limit = fin(c?.temperatureLimitC) ? `${Math.round(c.temperatureLimitC)} °C` : MISSING;
  const avgFreq = fin(c?.avgFreqMhz) ? c!.avgFreqMhz : (fin(c?.currentMhz) ? c!.currentMhz : null);
  return [
    { title: "功耗与限制", rows: [
      { label: "长时功耗上限 (PL1)", value: fin(c?.pl1W) ? `${fmt1(c!.pl1W)} W` : MISSING },
      { label: "短时功耗上限 (PL2)", value: fin(c?.pl2W) ? `${fmt1(c!.pl2W)} W` : MISSING },
      { label: "PL1 时间窗口", value: fmtWindowMs(c?.pl1TimeWindowMs) },
      { label: "PL2 时间窗口", value: fmtWindowMs(c?.pl2TimeWindowMs) },
      { label: "标称热设计功耗", value: fin(c?.tdpW) ? `${fmt1(c!.tdpW)} W` : MISSING },
    ] },
    { title: "电压与电流", rows: [
      { label: "核心 VID", value: fin(c?.coreVoltageV) ? `${Number(c!.coreVoltageV).toFixed(2)} V` : MISSING },
    ] },
    { title: "频率", rows: [
      { label: "Ring 频率", value: fin(c?.ringFreqMhz) ? `${Math.round(Number(c!.ringFreqMhz))} MHz` : MISSING },
      { label: "Ring 最低频率限制", value: fin(c?.ringMinFreqMhz) ? `${Math.round(Number(c!.ringMinFreqMhz))} MHz` : MISSING },
      { label: "Ring 最高频率限制", value: fin(c?.ringMaxFreqMhz) ? `${Math.round(Number(c!.ringMaxFreqMhz))} MHz` : MISSING },
      { label: "平均核心频率", value: avgFreq != null ? fmtGhz(avgFreq) : MISSING },
      { label: "基准时钟", value: base ? fmtGhz(base) : MISSING },
    ] },
    { title: "温度", rows: [
      { label: "温度上限", value: limit },
      { label: "Ring 倍频", value: fin(c?.ringRatio) ? `× ${Number(c!.ringRatio).toFixed(1)}` : MISSING },
      { label: "平均有效频率", value: fin(c?.avgEffectiveFreqMhz) ? fmtGhz(c!.avgEffectiveFreqMhz) : MISSING },
    ] },
  ];
});

/** ACPI / 系统传感器（后端 sensors 分区真实返回的行） */
const acpiSensors = computed(() => (props.sensors ?? []).filter(s => String(s.kind ?? "").toLowerCase().includes("temp")));
</script>

<template>
  <div class="pv cpu-view" :data-page="page">
    <PerfHead title="CPU" :model="cpuName" :page="page" @update:page="page = $event" />

    <!-- ============ 概览 ============ -->
    <template v-if="page === 'overview'">
      <!-- 多核视图：每个逻辑处理器一张小图（0 1.19 GHz / 15%） -->
      <div
        v-if="effectiveMode === 'logical'"
        class="cpu-grid"
        :style="{ '--tone': 'var(--argus-cpu)' }"
        @contextmenu.prevent="openMenu"
      >
        <div
          v-for="(pct, idx) in coreValues"
          :key="idx"
          class="cpu-core"
          :data-core="idx"
        >
          <div class="cpu-core__cap">
            <span class="cpu-core__name"><b>{{ idx }}</b><small v-if="freqText">{{ freqText }}</small></span>
            <span class="cpu-core__val">{{ Math.round(pct) }}%</span>
          </div>
          <PerfChart
            :series="coreSeries(idx)"
            :times="hist.times"
            :max="100"
            :height="62"
            :tooltip="coreTip(idx)"
            :aria-label="`核心 ${idx} 利用率曲线`"
          />
        </div>
      </div>

      <!-- 整体视图：单条总利用率 -->
      <div v-else class="pv-frame cpu-overall" :style="{ '--tone': 'var(--argus-cpu)' }" @contextmenu.prevent="openMenu">
        <div class="pv-frame__cap">
          <span class="pv-frame__label">利用率<small v-if="!coreValues.length">多核读数未提供</small></span>
          <span class="pv-frame__value">{{ fin(info.cpuPercent) ? Math.round(clamp(info.cpuPercent)) : MISSING }}<small v-if="fin(info.cpuPercent)">%</small></span>
        </div>
        <div class="pv-plot">
          <span class="pv-frame__ymax">100%</span>
          <PerfChart
            :series="overallSeries()"
            :times="hist.times"
            :max="100"
            :height="186"
            :tooltip="overallTip"
            aria-label="CPU 总利用率曲线"
          />
        </div>
        <div class="pv-frame__axis">
          <span>{{ spanText }}</span>
          <span class="pv-frame__legend">
            <span><i :style="{ color: 'var(--argus-cpu)' }"></i>总利用率</span>
            <span v-if="showKernel && hasKernel"><i class="is-dashed" :style="{ color: 'var(--argus-danger)' }"></i>内核时间</span>
          </span>
        </div>
      </div>

      <!-- 读数 + 规格 -->
      <div class="pv-stats">
        <div class="pv-figures pv-figures--wide">
          <div v-for="s in stats" :key="s.title" class="pv-stat">
            <span class="pv-stat__title">{{ s.title }}</span>
            <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small><small v-if="s.small">{{ s.small }}</small></span>
          </div>
        </div>
        <dl class="pv-specs">
          <template v-for="s in specs" :key="s.label">
            <dt>{{ s.label }}</dt>
            <dd :class="{ 'is-muted': s.value === MISSING }">{{ s.value }}</dd>
          </template>
        </dl>
      </div>
    </template>

    <!-- ============ 详情 ============ -->
    <template v-else>
      <div class="pv-card">
        <div class="pv-card__head"><h4 class="pv-card__title">处理器信息</h4></div>
        <dl class="cpu-info">
          <template v-for="r in processRows" :key="r.label">
            <dt>{{ r.label }}</dt>
            <dd :class="{ 'is-muted': r.value === MISSING }">{{ r.value }}</dd>
          </template>
        </dl>
        <p class="pv-note">家族 / 型号 / 步进与微码版本来自处理器标识；指令集来自 /proc/cpuinfo flags 或通道提供的能力位，通道不支持时显示「—」。</p>
      </div>

      <div class="pv-card">
        <div class="pv-card__head">
          <h4 class="pv-card__title">温度与功耗曲线</h4>
          <span class="pv-card__note">{{ tempRange }}</span>
        </div>
        <div class="pv-grid2">
          <div class="pv-frame" :style="{ '--tone': 'var(--argus-cpu)' }">
            <div class="pv-frame__cap">
              <span class="pv-frame__label">温度</span>
              <span class="pv-frame__value">{{ tempLatest }}</span>
            </div>
            <div class="pv-plot">
              <span class="pv-frame__ymax">100 °C</span>
              <PerfChart :series="tempSeries" :times="hist.times" :max="100" :height="120" :tooltip="tempTip" aria-label="CPU 温度曲线" />
            </div>
            <div class="pv-frame__axis">
              <span>{{ spanText }}</span>
              <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-cpu)' }"></i>温度</span></span>
            </div>
          </div>
          <div class="pv-frame" :style="{ '--tone': 'var(--argus-cpu)' }">
            <div class="pv-frame__cap">
              <span class="pv-frame__label">功耗</span>
              <span class="pv-frame__value">{{ fin(info.cpuPowerW) ? fmt1(info.cpuPowerW) : MISSING }}<small v-if="fin(info.cpuPowerW)">W</small></span>
            </div>
            <p class="pv-empty">{{ fin(info.cpuPowerW) ? "功耗曲线需连续采样，当前显示实时读数" : "通道未提供处理器功耗" }}</p>
          </div>
        </div>
      </div>

      <div class="pv-card">
        <div class="pv-card__head">
          <h4 class="pv-card__title">内部传感器</h4>
          <span class="pv-card__note">PL1 / PL2 / VID / Ring 频率：由 RAPL / hwmon / MSR 级采集提供，通道不支持时显示「—」</span>
        </div>
        <div class="cpu-sensors">
          <div v-for="g in sensorGroups" :key="g.title" class="cpu-sensor">
            <h5>{{ g.title }}</h5>
            <dl>
              <template v-for="r in g.rows" :key="r.label">
                <dt>{{ r.label }}</dt>
                <dd class="is-muted">{{ r.value }}</dd>
              </template>
            </dl>
          </div>
        </div>
        <p v-if="acpiSensors.length" class="pv-note cpu-acpi">
          系统热区传感器：<template v-for="(s, i) in acpiSensors" :key="`${s.name}-${i}`"><span v-if="i"> · </span>{{ s.name }} {{ fin(s.value) ? `${s.value.toFixed(1)} ${s.unit || "°C"}` : MISSING }}</template>
        </p>
      </div>
    </template>

    <!-- 图 3：图表右键菜单 -->
    <div v-if="menu" class="cpu-menu-mask" @click="menu = null" @contextmenu.prevent="openMenu">
      <div class="cpu-menu" role="menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" @click.stop>
        <button type="button" role="menuitemradio" class="cpu-menu__item" :aria-checked="effectiveMode === 'overall'" @click="setMode('overall')">
          <span class="cpu-menu__check">{{ effectiveMode === "overall" ? "✓" : "" }}</span>整体视图
        </button>
        <button type="button" role="menuitemradio" class="cpu-menu__item" :aria-checked="effectiveMode === 'logical'" :disabled="!coreValues.length" @click="setMode('logical')">
          <span class="cpu-menu__check">{{ effectiveMode === "logical" ? "✓" : "" }}</span>多核视图
        </button>
        <div class="cpu-menu__sep" role="separator"></div>
        <button
          type="button"
          role="menuitemcheckbox"
          class="cpu-menu__item"
          :class="{ 'is-disabled': !hasKernel }"
          :aria-checked="showKernel && hasKernel"
          :aria-disabled="!hasKernel"
          :disabled="!hasKernel"
          :title="hasKernel ? '在利用率曲线上叠加内核时间（虚线）' : '当前采集通道未提供内核时间'"
          @click="showKernel = !showKernel; menu = null"
        >
          <span class="cpu-menu__check">{{ showKernel && hasKernel ? "✓" : "" }}</span>显示内核时间
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

/* 多核网格：每核一张小图（淡蓝底 + 深蓝曲线） */
.cpu-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(178px, 1fr));
  gap: 10px;
}
.cpu-core {
  min-width: 0;
  padding: 7px 9px 3px;
  border: 1px solid var(--argus-stroke);
  border-radius: 6px;
  background: color-mix(in srgb, var(--tone) 7%, transparent);
}
.cpu-core__cap {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 1px;
  font-size: 11px;
  color: var(--argus-ink-2);
  font-variant-numeric: tabular-nums;
}
.cpu-core__name { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; overflow: hidden; white-space: nowrap; }
.cpu-core__name b { font-weight: 600; color: var(--argus-ink); }
.cpu-core__name small { font-size: 11px; color: var(--argus-ink-3); }
.cpu-core__val { color: var(--argus-ink); font-weight: 500; }

.cpu-overall { min-width: 0; }

/* 详情：处理器信息 / 内部传感器 的标签-数值两列 */
.cpu-info,
.cpu-sensor dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 6px 20px;
  margin: 0;
  align-items: baseline;
}
.cpu-info dt,
.cpu-sensor dt { font-size: 13px; color: var(--argus-ink-2); white-space: nowrap; }
.cpu-info dd,
.cpu-sensor dd { margin: 0; min-width: 0; font-size: 13px; color: var(--argus-ink); overflow-wrap: anywhere; }
.cpu-info dd.is-muted,
.cpu-sensor dd.is-muted { color: var(--argus-ink-3); }

.cpu-sensors {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px 18px;
}
.cpu-sensor { min-width: 0; }
.cpu-sensor h5 {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--argus-ink);
}
.cpu-sensor dl { gap: 4px 14px; }
.cpu-sensor dt, .cpu-sensor dd { font-size: 12px; }
.cpu-acpi { margin-top: 12px; }

/* 图 3 右键菜单 */
.cpu-menu-mask { position: fixed; inset: 0; z-index: 3000; }
.cpu-menu {
  position: fixed;
  min-width: 168px;
  padding: 5px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 8px;
  background: var(--argus-layer-strong);
  backdrop-filter: blur(14px);
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
  color: var(--argus-ink);
}
.cpu-menu__item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px 10px 6px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.cpu-menu__item:hover:not(.is-disabled) { background: var(--argus-hover); }
.cpu-menu__item.is-disabled { color: var(--argus-ink-3); cursor: default; }
.cpu-menu__check { display: inline-grid; place-items: center; width: 16px; height: 16px; font-size: 12px; }
.cpu-menu__sep { height: 1px; margin: 4px 6px; background: var(--argus-stroke-strong); }
</style>
