<script setup lang="ts">
/**
 * 电池视图（Argus `performance_battery_npu.rs` 电池版式的同款 UI）：
 * 电量曲线 + 电量 / 状态 / 电压 / 剩余时间 / 健康度 / 循环次数 / 温度 / 容量读数 + 电池信息。
 *
 * <p>数据来源：batteries 分区（BatteryRowVO：name / percentage / state / timeToEmptySec /
 * timeToFullSec）与采样缓冲的电量曲线；电压、循环次数、容量等通道未提供时显示「—」。</p>
 */
import { computed } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfBatteryRow, PerfHist, PerfInfo } from "./usePerfFeed";
import { MISSING, batteryStateText, fin, fmtAgo, fmtDuration, fmtSpan } from "./format";

const props = withDefaults(defineProps<{
  battery: PerfBatteryRow;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
}>(), {});

const spanText = computed(() => fmtSpan(props.spanSec));
const pct = computed(() => (fin(props.battery.percentage) ? Math.max(0, Math.min(100, props.battery.percentage)) : null));
const stateText = computed(() => batteryStateText(props.battery.state));
const model = computed(() => String(props.battery.name ?? "").trim() || "电池");

/** 剩余时间：放电看 timeToEmptySec，充电看 timeToFullSec */
const remainingText = computed(() => {
  const s = String(props.battery.state ?? "").toLowerCase();
  if (s === "discharging" && fin(props.battery.timeToEmptySec) && props.battery.timeToEmptySec > 0) {
    return fmtDuration(props.battery.timeToEmptySec);
  }
  if (s === "charging" && fin(props.battery.timeToFullSec) && props.battery.timeToFullSec > 0) {
    return fmtDuration(props.battery.timeToFullSec);
  }
  return MISSING;
});

const series = computed<ChartSeries[]>(() => [{ values: props.hist.battery.map(s => s.v), color: "var(--argus-net)", fill: true }]);

function batteryTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const v = props.hist.battery[idx]?.v;
  return [ago, `— 电量 ${fin(v) ? `${Math.round(v)}%` : MISSING}`];
}

const stats = computed(() => [
  { title: "电量", value: pct.value != null ? String(Math.round(pct.value)) : MISSING, unit: pct.value != null ? "%" : "", note: "" },
  { title: "状态", value: stateText.value, unit: "", note: "" },
  { title: "电压", value: MISSING, unit: "V", note: "" },
  { title: "剩余时间", value: remainingText.value, unit: "", note: remainingText.value === MISSING ? "通道未提供" : "" },
  { title: "健康度", value: MISSING, unit: "%", note: "" },
  { title: "循环次数", value: MISSING, unit: "", note: "" },
  { title: "温度", value: MISSING, unit: "°C", note: "" },
  { title: "容量", value: MISSING, unit: "mWh", note: "" },
  { title: "满充容量", value: MISSING, unit: "mWh", note: "" },
  { title: "设计容量", value: MISSING, unit: "mWh", note: "" },
]);

const specs = [
  { label: "化学类型", value: MISSING },
  { label: "厂商", value: MISSING },
  { label: "型号", value: model.value },
  { label: "序列号", value: MISSING },
  { label: "出厂日期", value: MISSING },
];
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
        <PerfChart :series="series" :max="100" :height="186" :tooltip="batteryTip" aria-label="电池电量曲线" />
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
