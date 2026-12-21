<script setup lang="ts">
/**
 * 电池视图（Argus `performance_battery_npu.rs` 电池版式的同款 UI）：
 * 电量曲线 + 电量 / 状态 / 电压 / 剩余时间 / 健康度 / 循环次数 / 温度 / 容量读数 + 电池信息。
 *
 * <p>数据来源：perf 性能扩展快照的 batteries（电压 / 满充容量 / 循环次数 / 化学类型 / 厂商 /
 * 型号 / 序列号）与 batteries 分区（BatteryRowVO：name / percentage / state / timeToEmptySec /
 * timeToFullSec）及采样缓冲的电量曲线；通道未提供时显示「—」。</p>
 */
import { computed } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfBatteryDetail, PerfBatteryRow, PerfHist, PerfInfo, PerfSnapshot } from "./usePerfFeed";
import { MISSING, batteryStateText, fin, fmtAgo, fmtCount, fmtDuration, fmtSpan } from "./format";

const props = withDefaults(defineProps<{
  battery: PerfBatteryRow;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  /** perf 性能扩展快照（电池详情） */
  snap?: PerfSnapshot | null;
}>(), { snap: null });

const spanText = computed(() => fmtSpan(props.spanSec));
/** perf 快照里当前电池的详情（通道不支持时为 null） */
const detail = computed<PerfBatteryDetail | null>(() => props.snap?.batteries?.[props.index] ?? null);
const pct = computed(() => {
  const raw = fin(detail.value?.percentage) ? detail.value!.percentage : props.battery.percentage;
  return fin(raw) ? Math.max(0, Math.min(100, raw)) : null;
});
const stateText = computed(() => batteryStateText(detail.value?.state ?? props.battery.state));
const model = computed(() => String(detail.value?.model || props.battery.name || "").trim() || "电池");

/** 剩余时间：放电看 timeToEmptySec，充电看 timeToFullSec（batteries 分区优先，回落快照内同名字段） */
const remainingText = computed(() => {
  const s = String(props.battery.state ?? detail.value?.state ?? "").toLowerCase();
  const toEmpty = fin(props.battery.timeToEmptySec) && props.battery.timeToEmptySec > 0 ? props.battery.timeToEmptySec : detail.value?.timeToEmptySec;
  const toFull = fin(props.battery.timeToFullSec) && props.battery.timeToFullSec > 0 ? props.battery.timeToFullSec : detail.value?.timeToFullSec;
  if (s === "discharging" && fin(toEmpty) && toEmpty > 0) return fmtDuration(toEmpty);
  if (s === "charging" && fin(toFull) && toFull > 0) return fmtDuration(toFull);
  return MISSING;
});

const series = computed<ChartSeries[]>(() => [{ values: props.hist.battery.map(s => s.v), color: "var(--argus-net)", fill: true }]);

function batteryTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const v = props.hist.battery[idx]?.v;
  return [ago, `— 电量 ${fin(v) ? `${Math.round(v)}%` : MISSING}`];
}

/** 满充容量（mWh）/ 设计容量（mWh）：快照的 fullChargeMah / designMah */
const fullChargeMah = computed(() => (fin(detail.value?.fullChargeMah) && detail.value!.fullChargeMah! > 0 ? detail.value!.fullChargeMah! : null));
const designMah = computed(() => (fin(detail.value?.designMah) && detail.value!.designMah! > 0 ? detail.value!.designMah! : null));
const healthPct = computed(() => (fullChargeMah.value != null && designMah.value != null ? Math.max(0, Math.min(100, (fullChargeMah.value / designMah.value) * 100)) : null));
const voltageText = computed(() => (fin(detail.value?.voltageV) ? String(Math.round(detail.value!.voltageV! * 1000) / 1000) : MISSING));

const stats = computed(() => [
  { title: "电量", value: pct.value != null ? String(Math.round(pct.value)) : MISSING, unit: pct.value != null ? "%" : "", note: "" },
  { title: "状态", value: stateText.value, unit: "", note: "" },
  { title: "电压", value: voltageText.value, unit: "V", note: "" },
  { title: "剩余时间", value: remainingText.value, unit: "", note: remainingText.value === MISSING ? "通道未提供" : "" },
  { title: "健康度", value: healthPct.value != null ? String(Math.round(healthPct.value)) : MISSING, unit: healthPct.value != null ? "%" : "", note: "" },
  { title: "循环次数", value: fin(detail.value?.cycleCount) ? fmtCount(detail.value!.cycleCount) : MISSING, unit: "", note: "" },
  { title: "温度", value: fin(detail.value?.temperatureC) ? String(Math.round(detail.value!.temperatureC!)) : MISSING, unit: "°C", note: "" },
  { title: "容量", value: fullChargeMah.value != null ? fmtCount(fullChargeMah.value) : MISSING, unit: fullChargeMah.value != null ? "mWh" : "", note: "" },
  { title: "满充容量", value: fullChargeMah.value != null ? fmtCount(fullChargeMah.value) : MISSING, unit: fullChargeMah.value != null ? "mWh" : "", note: "" },
  { title: "设计容量", value: designMah.value != null ? fmtCount(designMah.value) : MISSING, unit: designMah.value != null ? "mWh" : "", note: "" },
]);

const specs = computed(() => [
  { label: "化学类型", value: String(detail.value?.chemistry ?? "").trim() || MISSING },
  { label: "厂商", value: String(detail.value?.manufacturer ?? "").trim() || MISSING },
  { label: "型号", value: String(detail.value?.model ?? "").trim() || model.value },
  { label: "序列号", value: String(detail.value?.serial ?? "").trim() || MISSING },
  { label: "出厂日期", value: String(detail.value?.manufactureDate ?? "").trim() || MISSING },
]);
</script>

<template>
  <div class="pv bat-view">
    <PerfHead :title="index === 0 ? '电池' : `电池 ${index}`" :model="model" />

    <!-- 电量曲线 -->
    <div class="pv-frame bat-chart" :style="{ '--tone': 'var(--argus-net)' }">
      <div class="pv-frame__cap">
        <span class="pv-frame__label">电池电量</span>
        <span class="pv-frame__value">{{ pct != null ? Math.round(pct) : MISSING }}<small v-if="pct != null">%</small></span>
      </div>
      <div class="pv-plot">
        <span class="pv-frame__ymax">100%</span>
        <PerfChart :series="series" :times="hist.times" :max="100" :height="186" :tooltip="batteryTip" aria-label="电池电量曲线" />
      </div>
      <div class="pv-frame__axis">
        <span>{{ spanText }}</span>
        <span class="pv-frame__legend">
          <span><i :style="{ color: 'var(--argus-net)' }"></i>电量</span>
          <span class="bat-state">{{ stateText }}</span>
        </span>
      </div>
    </div>

    <!-- 读数 -->
    <div class="pv-stats">
      <div class="pv-figures bat-figures">
        <div v-for="s in stats" :key="s.title" class="pv-stat">
          <span class="pv-stat__title">{{ s.title }}</span>
          <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit && s.value !== MISSING">{{ s.unit }}</small></span>
          <span v-if="s.note" class="pv-stat__note">{{ s.note }}</span>
        </div>
      </div>
      <dl class="pv-specs">
        <template v-for="s in specs" :key="s.label">
          <dt>{{ s.label }}</dt>
          <dd :class="{ 'is-muted': s.value === MISSING }">{{ s.value }}</dd>
        </template>
      </dl>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

.bat-chart { min-width: 0; }
.bat-state { color: var(--argus-ink-2); }
.bat-figures { grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); }
</style>
