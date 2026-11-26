<template>
  <section class="weather-hero" :data-scene="scene">
    <div class="weather-hero__scene" aria-hidden="true">
      <svg viewBox="0 0 240 180" fill="none">
        <g v-if="scene === 'clear' || scene === 'cloudy'" class="weather-sun"><circle cx="170" cy="56" r="27" /><circle cx="170" cy="56" r="39" class="weather-sun__halo" /></g>
        <g v-if="scene !== 'clear'" class="weather-cloud"><path d="M58 97c-22 0-24-34-3-38 4-32 50-40 65-12 25-9 46 10 43 32 23 8 17 35-5 35H66c-12 0-17-9-8-17Z" /></g>
        <g v-if="scene === 'rain' || scene === 'thunder'" class="weather-rain"><path v-for="x in [72,100,128,156]" :key="x" :d="`M${x} 125l-7 18`" /></g>
        <g v-if="scene === 'snow'" class="weather-snow"><path v-for="x in [76,114,152]" :key="x" :d="`M${x} 126v22m-9-16 18 10m-18 0 18-10`" /></g>
        <g v-if="scene === 'fog'" class="weather-fog"><path d="M43 130h135M60 142h140M35 154h125" /></g>
        <path v-if="scene === 'thunder'" class="weather-bolt" d="m125 86-19 36h17l-11 32 36-45h-20l13-23Z" />
        <path v-if="scene === 'clear'" class="weather-horizon" d="M32 140c42-22 74-22 114 0s54 10 72 0" />
      </svg>
    </div>
    <header class="weather-hero__place"><ReIcon name="ri:map-pin-2-line" size="14" /><span>{{ location }}</span><span class="weather-hero__live">实况</span></header>
    <div class="weather-hero__reading"><strong>{{ temp ?? '—' }}</strong><span>°C</span></div>
    <div class="weather-hero__description">{{ description }}<span v-if="tempMin != null && tempMax != null">{{ tempMin }}° / {{ tempMax }}°</span></div>
    <dl class="weather-hero__metrics">
      <el-tooltip v-for="metric in metrics" :key="metric.label" :content="metric.tip" :show-after="200">
        <div><dt><ReIcon :name="metric.icon" size="14" />{{ metric.label }}</dt><dd>{{ metric.value }}</dd></div>
      </el-tooltip>
    </dl>
  </section>
</template>
<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{ code: number | null; location: string; description: string; temp: number | null; feelsLike: number | null; humidity: number | null; windSpeed: number | null; windDir: string; tempMin?: number; tempMax?: number; precip?: number }>();
const scene = computed(() => {
  const code = props.code;
  if (code == null) return "cloudy";
  if (code === 0) return "clear";
  if (code <= 3) return "cloudy";
  if (code <= 48) return "fog";
  if (code <= 67) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "rain";
  if (code <= 86) return "snow";
  if (code <= 99) return "thunder";
  return "cloudy";
});
const metrics = computed(() => [
  { label: "体感", value: `${props.feelsLike ?? '—'}°`, icon: "ri:temp-hot-line", tip: `体感 ${props.feelsLike ?? '—'}°C · 实况 ${props.temp ?? '—'}°C` },
  { label: "湿度", value: `${props.humidity ?? '—'}%`, icon: "ri:drop-line", tip: `相对湿度 ${props.humidity ?? '—'}% · 今日降水 ${props.precip ?? '—'}mm` },
  { label: "风速", value: `${props.windSpeed ?? '—'} km/h`, icon: "ri:windy-line", tip: `${props.windDir || '无持续风向'} · ${props.windSpeed ?? '—'}km/h` },
]);
</script>
<style scoped>
.weather-hero { position: relative; isolation: isolate; flex-shrink: 0; overflow: hidden; padding: 20px 20px 0; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-xl); color: var(--el-text-color-primary); background: linear-gradient(135deg, var(--weather-clear-surface), var(--el-bg-color)); }
.weather-hero[data-scene="cloudy"], .weather-hero[data-scene="fog"] { background: linear-gradient(135deg, var(--weather-cloud-surface), var(--el-bg-color)); }
.weather-hero[data-scene="rain"], .weather-hero[data-scene="snow"] { background: linear-gradient(135deg, var(--weather-rain-surface), var(--el-bg-color)); }
.weather-hero[data-scene="thunder"] { background: linear-gradient(135deg, var(--weather-storm-surface), var(--el-bg-color)); }
.weather-hero__scene { position: absolute; z-index: -1; right: -8px; top: 18px; width: 61%; color: var(--weather-cloud-ink); }
.weather-hero__scene svg { width: 100%; }
.weather-sun { fill: var(--weather-sun); transform-origin: 170px 56px; animation: weather-breathe 8s var(--ease-out) infinite; }
.weather-sun__halo { fill: none; stroke: var(--weather-sun); stroke-width: 12; opacity: .16; }
.weather-cloud { fill: var(--weather-cloud-ink); opacity: .3; animation: weather-drift 8s ease-in-out infinite alternate; }
.weather-rain, .weather-snow, .weather-fog { stroke: var(--weather-cloud-ink); stroke-width: 3; stroke-linecap: round; opacity: .6; }
.weather-rain { animation: weather-fall 1.8s linear infinite; }
.weather-snow { animation: weather-fall 5s ease-in-out infinite; }
.weather-bolt { fill: var(--weather-sun); }
.weather-horizon { stroke: var(--weather-cloud-ink); stroke-width: 2; opacity: .2; }
.weather-hero__place { display: flex; align-items: center; gap: 5px; font-size: 13px; max-width: 70%; }
.weather-hero__place > span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.weather-hero__live { padding: 2px 6px; font-size: 10px; border-radius: var(--radius-sm); background: var(--el-bg-color); color: var(--el-text-color-secondary); white-space: nowrap; }
.weather-hero__reading { display: flex; align-items: flex-start; gap: 4px; margin-top: 18px; font-variant-numeric: tabular-nums; }
.weather-hero__reading strong { font-size: 58px; line-height: 1; font-weight: 500; letter-spacing: -3px; }
.weather-hero__reading > span { margin-top: 7px; font-size: 18px; }
.weather-hero__description { display: flex; align-items: center; gap: 12px; margin: 10px 0 20px; font-size: 14px; }
.weather-hero__description > span { font-size: 12px; color: var(--el-text-color-secondary); }
.weather-hero__metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 14px 0; border-top: 1px solid var(--el-border-color-lighter); }
.weather-hero__metrics > div + div { border-left: 1px solid var(--el-border-color-lighter); padding-left: 14px; }
.weather-hero__metrics dt { display: flex; gap: 5px; align-items: center; color: var(--el-text-color-secondary); font-size: 11px; }
.weather-hero__metrics dd { margin: 6px 0 0; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
@keyframes weather-drift { to { transform: translateX(8px); } }
@keyframes weather-fall { 50% { transform: translateY(6px); opacity: .35; } }
@keyframes weather-breathe { 50% { transform: scale(1.05); } }
@media (prefers-reduced-motion: reduce) { .weather-hero svg * { animation: none; } }
</style>
