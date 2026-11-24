<!--
  BlockGauge —— 仪表盘区块：单指标进度环（echarts gauge）。

  数值取首行记录的 valueKey / valuePath，取不到显示空态。
-->
<script setup lang="ts">
import { computed } from "vue";
import * as echarts from "echarts";
import { useBlockData } from "../useBlockData";
import { formatNumber, numberKeys, pickValue, recordNumber } from "../blockData";
import { CHART_AXIS_COLOR, CHART_PRIMARY, useEcharts } from "../useEcharts";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, raw, error, loading } = useBlockData(() => props.block);

const value = computed<number | null>(() => {
  const fromRecord = records.value.length ? recordNumber(records.value[0], numberKeys(props.block)) : null;
  if (fromRecord !== null) {
    return fromRecord;
  }
  const path = props.block.options?.valuePath;
  if (path) {
    const nested = pickValue(raw.value, path);
    const num = typeof nested === "number" ? nested : typeof nested === "string" ? Number(nested) : NaN;
    if (Number.isFinite(num)) {
      return num;
    }
  }
  return null;
});

const display = computed(() => (value.value === null ? "--" : formatNumber(value.value)));

const { el } = useEcharts(() => {
  if (value.value === null) {
    return null;
  }
  return {
    series: [
      {
        type: "gauge",
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: 100,
        progress: { show: true, width: 12, itemStyle: { color: CHART_PRIMARY } },
        axisLine: { lineStyle: { width: 12, color: [[1, "rgba(147, 180, 216, 0.2)"]] } },
        axisTick: { show: false },
        splitLine: { length: 6, lineStyle: { color: "rgba(147, 180, 216, 0.35)" } },
        axisLabel: { color: CHART_AXIS_COLOR, fontSize: 9, distance: 14 },
        pointer: { width: 4, itemStyle: { color: CHART_PRIMARY } },
        detail: {
          valueAnimation: true,
          fontSize: 24,
          color: "#e8f4ff",
          offsetCenter: [0, "62%"],
          formatter: () => `${display.value}${props.block.options?.unit ?? ""}`,
        },
        data: [{ value: Math.max(0, Math.min(100, value.value)) }],
      },
    ],
  } satisfies echarts.EChartsOption;
}, [value]);
</script>

<template>
  <div class="bs-gauge">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <template v-else>
      <div ref="el" class="bs-gauge__canvas"></div>
      <span v-if="!loading && value === null" class="bs-status__hint bs-gauge__empty">暂无数据</span>
    </template>
  </div>
</template>

<style scoped>
.bs-gauge {
  position: relative;
  width: 100%;
  height: 100%;
}

.bs-gauge__canvas {
  width: 100%;
  height: 100%;
}

.bs-gauge__empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
