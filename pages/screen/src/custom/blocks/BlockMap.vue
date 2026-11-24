<!--
  BlockMap —— 地图区块：中国 / 世界地图（echarts geo）。

  geojson 取模块内置 assets（Natural Earth 衍生，公有领域），构建期 ?raw 装载，
  不引入任何网络地图依赖。数据记录可按 labelKey/valueKey 做区域数值着色；
  无数据时仅渲染底图。
-->
<script setup lang="ts">
import { computed } from "vue";
import * as echarts from "echarts";
import { useBlockData } from "../useBlockData";
import { extractSeries } from "../blockData";
import { CHART_AXIS_COLOR, useEcharts } from "../useEcharts";
import { geo } from "../../lib/assets";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, error, loading } = useBlockData(() => props.block);

const region = computed(() => props.block.options?.mapRegion ?? "china");
const mapName = computed(() => (region.value === "world" ? "bs-world" : "bs-china"));

/** geojson 文本 → echarts 注册（同一名只注册一次） */
const registered = new Set<string>();
function ensureMap(name: string, json: string): void {
  if (registered.has(name)) {
    return;
  }
  echarts.registerMap(name, JSON.parse(json) as Parameters<typeof echarts.registerMap>[1]);
  registered.add(name);
}

const series = computed(() => extractSeries(records.value, props.block));

const { el } = useEcharts(() => {
  const json = region.value === "world" ? geo.world : geo.china;
  const name = mapName.value;
  try {
    ensureMap(name, json);
  } catch {
    return null;
  }
  const data = series.value.map((item) => ({ name: item.label, value: item.value }));
  const hasData = data.length > 0;
  return {
    tooltip: { trigger: "item" },
    visualMap: hasData
      ? {
          min: Math.min(...data.map((item) => item.value)),
          max: Math.max(...data.map((item) => item.value)),
          calculable: false,
          inRange: { color: ["#164e63", "#0891b2", "#38bdf8", "#a5f3fc"] },
          textStyle: { color: CHART_AXIS_COLOR, fontSize: 9 },
          left: 8,
          bottom: 8,
        }
      : undefined,
    series: [
      {
        type: "map",
        map: name,
        roam: false,
        zoom: region.value === "world" ? 1.05 : 1,
        data,
        label: { show: false },
        itemStyle: { borderColor: "rgba(125, 211, 252, 0.5)", borderWidth: 0.6 },
        emphasis: { label: { show: true, color: "#e8f4ff", fontSize: 10 }, itemStyle: { areaColor: "#818cf8" } },
      },
    ],
  } satisfies echarts.EChartsOption;
}, [series, region]);
</script>

<template>
  <div class="bs-map">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <template v-else>
      <div ref="el" class="bs-map__canvas"></div>
      <span v-if="!loading && !series.length" class="bs-map__badge">底图模式（未取到区域数值）</span>
    </template>
  </div>
</template>

<style scoped>
.bs-map {
  position: relative;
  width: 100%;
  height: 100%;
}

.bs-map__canvas {
  width: 100%;
  height: 100%;
}

.bs-map__badge {
  position: absolute;
  right: 8px;
  bottom: 6px;
  font-size: 10px;
  letter-spacing: 0.08em;
  color: rgba(147, 180, 216, 0.6);
}
</style>
