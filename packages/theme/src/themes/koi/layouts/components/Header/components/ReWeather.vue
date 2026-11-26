<template>
  <el-popover placement="bottom-end" :width="440" trigger="hover" :offset="10" popper-class="koi-weather-popover" :show-arrow="false">
    <template #reference>
      <button class="weather-trigger" type="button" :aria-label="`天气：${location} ${weatherDesc} ${temp ?? '—'}°C`">
        <ReIcon v-if="weatherCode != null" :name="wmoToFluentIcon(weatherCode)" size="20" />
        <el-icon v-else :size="16"><Loading /></el-icon><span>{{ temp ?? '—' }}°C</span>
      </button>
    </template>
    <div class="kw-panel" v-loading="loading">
      <template v-if="hasWeather">
        <WeatherHero :code="weatherCode" :location="location" :description="weatherDesc" :temp="temp" :feels-like="feelsLike" :humidity="humidity" :wind-speed="windSpeed" :wind-dir="windDir" :temp-min="forecast[0]?.tempMin" :temp-max="forecast[0]?.tempMax" :precip="forecast[0]?.precip" />
        <section v-if="hourlyForecast.length" class="kw-section">
          <header class="kw-section__head"><strong>逐小时</strong><span>未来 24h</span></header>
          <div ref="hoursEl" class="kw-hours">
            <div v-for="(item, index) in hourlyForecast" :key="index" :ref="(el: Element | ComponentPublicInstance | null) => setHourRef(el, index)" class="kw-hour" :class="{ 'is-now': item.isNow, 'is-past': item.isPast }">
              <span class="kw-hour__time">{{ item.hour }}</span>
              <el-tooltip :content="hourTip(item)" :show-after="150"><span role="img" :aria-label="hourTip(item)"><ReIcon :name="wmoToFluentIcon(item.weatherCode)" size="26" /></span></el-tooltip>
              <strong>{{ item.temp }}°</strong>
            </div>
          </div>
          <div v-if="chart" class="kw-chart" @pointermove="onChartMove" @pointerleave="hoverIndex = -1" @pointercancel="hoverIndex = -1">
            <svg :viewBox="`0 0 ${CHART_W} ${CHART_H}`" preserveAspectRatio="none" aria-hidden="true">
              <defs><linearGradient id="koi-weather-area" x1="0" y1="0" x2="0" y2="1"><stop class="kw-chart__stop" offset="0%" stop-opacity=".24" /><stop class="kw-chart__stop" offset="100%" stop-opacity="0" /></linearGradient></defs>
              <path :d="chart.area" fill="url(#koi-weather-area)" /><path class="kw-chart__line kw-chart__line--ghost" :d="chart.feels" vector-effect="non-scaling-stroke" /><path class="kw-chart__line" :d="chart.line" vector-effect="non-scaling-stroke" />
            </svg>
            <i class="kw-chart__dot" :style="{ left: `${chart.dotX}%`, top: `${chart.dotY}%` }" aria-hidden="true"></i>
            <template v-if="hoverPoint">
              <i class="kw-chart__guide" :style="{ left: `${hoverPoint.x}%` }" aria-hidden="true"></i>
              <i class="kw-chart__dot" :style="{ left: `${hoverPoint.x}%`, top: `${hoverPoint.y}%` }" aria-hidden="true"></i>
              <div class="kw-tip" :class="{ 'kw-tip--below': hoverPoint.y < 40 }" :style="{ left: `${tipLeft}%`, top: `${hoverPoint.y}%` }"><span>{{ hoverPoint.item.hour }}</span><strong>{{ wmoToDesc(hoverPoint.item.weatherCode) }} {{ hoverPoint.item.temp }}°</strong><small>体感 {{ hoverPoint.item.feelsLike }}°{{ hoverPoint.item.precip ? ` · 降水 ${hoverPoint.item.precip}mm` : '' }}</small></div>
            </template>
          </div>
        </section>
        <section v-if="forecast.length" class="kw-section">
          <header class="kw-section__head"><strong>一周预报</strong><span>最低° / 最高°</span></header>
          <div class="kw-week">
            <div v-for="(item, index) in forecast" :key="item.date" class="kw-week__col">
              <span>{{ index === 0 ? '今天' : item.day }}</span>
              <el-tooltip :content="weekTip(item, index)" :show-after="150"><span role="img" :aria-label="weekTip(item, index)"><ReIcon :name="wmoToFluentIcon(item.weatherCode)" size="28" /></span></el-tooltip>
              <span class="kw-week__temp">{{ item.tempMin }}°<b> / {{ item.tempMax }}°</b></span>
            </div>
          </div>
        </section>
        <p class="kw-foot">更新于 {{ updatedAt }} · 每小时缓存</p>
      </template>
      <div v-else-if="!loading" class="kw-empty"><el-icon><Warning /></el-icon><span>天气数据暂不可用</span></div>
    </div>
  </el-popover>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch, type ComponentPublicInstance } from "vue";
import { Loading, Warning } from "@element-plus/icons-vue";
import { useWeather, wmoToDesc, type HourlyPoint, type ForecastDay } from "@repo/theme/composables/useWeather";
import { getGlobalTimer } from "@repo/work/timer";
import WeatherHero from "./weather/WeatherHero.vue";
const { weatherCode, temp, feelsLike, humidity, windSpeed, windDir, location, updatedAt, forecast, hourlyForecast, loading, hasWeather, weatherDesc, fetchWeather, markHourlyNow, wmoToFluentIcon } = useWeather();
function hourTip(item: HourlyPoint): string { return `${item.hour} ${wmoToDesc(item.weatherCode)} ${item.temp}°${item.precip ? ` · 降水 ${item.precip}mm` : ''}`; }
function weekTip(item: ForecastDay, index: number): string { return `${index === 0 ? '今天' : item.day} ${wmoToDesc(item.weatherCode)} ${item.tempMin}°/${item.tempMax}°${item.precipProb ? ` · 降水概率 ${item.precipProb}%` : ''}`; }
const CHART_W = 100;
const CHART_H = 36;
interface ChartPoint { x: number; y: number; yFeels: number; item: HourlyPoint }
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** 保留原 Catmull-Rom 温度/体感曲线与悬浮取数。 */
function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length < 2) return '';
  let d = `M ${r2(points[0].x)} ${r2(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] ?? p2;
    d += ` C ${r2(p1.x + (p2.x - p0.x) / 6)} ${r2(p1.y + (p2.y - p0.y) / 6)}, ${r2(p2.x - (p3.x - p1.x) / 6)} ${r2(p2.y - (p3.y - p1.y) / 6)}, ${r2(p2.x)} ${r2(p2.y)}`;
  }
  return d;
}
const chartPoints = computed<ChartPoint[]>(() => {
  const list = hourlyForecast.value;
  if (list.length < 2) return [];
  const values = list.flatMap(p => [p.temp, p.feelsLike]);
  const min = Math.min(...values), span = Math.max(Math.max(...values) - min, 1);
  const yPct = (v: number): number => ((5 + (CHART_H - 12) * (1 - (v - min) / span)) / CHART_H) * 100;
  return list.map((item, i) => ({ x: r2(100 * i / (list.length - 1)), y: r2(yPct(item.temp)), yFeels: r2(yPct(item.feelsLike)), item }));
});
const chart = computed(() => {
  const points = chartPoints.value;
  if (points.length < 2) return null;
  const toView = (p: { x: number; y: number }) => ({ x: p.x * CHART_W / 100, y: p.y * CHART_H / 100 });
  const line = smoothPath(points.map(toView)), now = points.find(p => p.item.isNow) ?? points[0];
  return { line, area: `${line} L ${CHART_W} ${CHART_H} L 0 ${CHART_H} Z`, feels: smoothPath(points.map(p => toView({ x: p.x, y: p.yFeels }))), dotX: now.x, dotY: now.y };
});
const hoverIndex = ref(-1);
const hoverPoint = computed(() => chartPoints.value[hoverIndex.value] ?? null);
const tipLeft = computed(() => Math.min(84, Math.max(16, hoverPoint.value?.x ?? 50)));
function onChartMove(event: PointerEvent): void {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  if (chartPoints.value.length < 2 || !rect.width) return;
  hoverIndex.value = Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * (chartPoints.value.length - 1));
}
const hoursEl = ref<HTMLElement | null>(null);
const hourEls: Array<HTMLElement | null> = [];
function setHourRef(el: Element | ComponentPublicInstance | null, index: number): void { hourEls[index] = el instanceof HTMLElement ? el : null; }
function scrollToNow(): void {
  const index = hourlyForecast.value.findIndex(item => item.isNow);
  if (index < 0) return;
  nextTick(() => {
    const parent = hoursEl.value, target = hourEls[index];
    if (parent && target) parent.scrollTo({ left: target.offsetLeft - (parent.clientWidth - target.clientWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}
watch(hourlyForecast, scrollToNow, { immediate: true });
let unsubscribeTimer: (() => void) | null = null;
let disposed = false;
onMounted(async () => { await fetchWeather(); if (disposed) return; scrollToNow(); unsubscribeTimer = getGlobalTimer().subscribe(tick => markHourlyNow(tick.timestamp)); });
onBeforeUnmount(() => { disposed = true; unsubscribeTimer?.(); });
</script>
<style scoped>
.weather-trigger { display: flex; align-items: center; gap: 5px; height: 36px; padding: 0 10px; border: 0; border-radius: var(--radius-md); color: var(--el-header-text-color); background: transparent; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.weather-trigger:hover { background: var(--el-header-icon-hover-bg-color); }
.weather-trigger:focus-visible { box-shadow: var(--focus-ring); outline: none; }
.kw-panel { display: flex; flex-direction: column; gap: 18px; max-height: min(76vh, 640px); padding: 12px; overflow: auto; scrollbar-width: thin; background: var(--el-bg-color); }
.kw-section { display: flex; flex-shrink: 0; flex-direction: column; gap: 10px; }
.kw-section__head { display: flex; justify-content: space-between; align-items: center; color: var(--el-text-color-primary); font-size: 13px; }
.kw-section__head > span { font-size: 11px; color: var(--el-text-color-secondary); }
.kw-hours { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: thin; padding-bottom: 4px; }
.kw-hour { display: flex; flex: none; flex-direction: column; align-items: center; gap: 7px; width: 52px; padding: 9px 0; border: 1px solid transparent; border-radius: var(--radius-lg); color: var(--el-text-color-primary); font-size: 13px; }
.kw-hour__time { font-size: 11px; color: var(--el-text-color-secondary); }
.kw-hour.is-past { opacity: .5; }
.kw-hour.is-now { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary-light-7); color: var(--el-color-primary); }
.kw-chart { position: relative; height: 92px; cursor: crosshair; }
.kw-chart > svg { display: block; width: 100%; height: 100%; }
.kw-chart__stop { stop-color: var(--el-color-primary); }
.kw-chart__line { fill: none; stroke: var(--el-color-primary); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.kw-chart__line--ghost { opacity: .4; stroke-width: 1.5; }
.kw-chart__dot { position: absolute; width: 8px; height: 8px; border: 2px solid var(--el-color-primary); border-radius: 50%; background: var(--el-bg-color); transform: translate(-50%, -50%); pointer-events: none; }
.kw-chart__guide { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--el-color-primary-light-7); pointer-events: none; }
.kw-tip { position: absolute; z-index: 2; display: flex; flex-direction: column; gap: 3px; padding: 7px 10px; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-md); background: var(--el-bg-color-overlay); color: var(--el-text-color-primary); box-shadow: var(--shadow-md); transform: translate(-50%, calc(-100% - 12px)); font-size: 11px; white-space: nowrap; pointer-events: none; }
.kw-tip--below { transform: translate(-50%, 12px); }
.kw-tip small { color: var(--el-text-color-secondary); }
.kw-week { display: flex; }
.kw-week__col { display: flex; flex: 1; min-width: 0; flex-direction: column; align-items: center; gap: 8px; font-size: 11px; color: var(--el-text-color-secondary); }
.kw-week__col + .kw-week__col { border-left: 1px solid var(--el-border-color-extra-light); }
.kw-week__temp { white-space: nowrap; font-variant-numeric: tabular-nums; }
.kw-week__temp b { color: var(--el-text-color-primary); font-weight: 600; }
.kw-foot { margin: 0; text-align: center; color: var(--el-text-color-placeholder); font-size: 11px; }
.kw-empty { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 90px; color: var(--el-text-color-secondary); font-size: 13px; }
</style>
<style>
.koi-weather-popover { max-width: calc(100vw - 24px); padding: 0 !important; overflow: hidden; background: var(--el-bg-color) !important; border: 1px solid var(--el-border-color-lighter) !important; border-radius: var(--radius-xl) !important; box-shadow: var(--shadow-lg) !important; }
</style>
