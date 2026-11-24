<!--
  BlockChart —— 图表区块：折线 / 柱状 / 饼图（echarts）。

  数据来自真实数据源（SQL / URL）；无数据时保持空态，不造演示数据。
-->
<script setup lang="ts">
import { computed } from "vue";
import * as echarts from "echarts";
import { useBlockData } from "../useBlockData";
import { extractSeries } from "../blockData";
import { CHART_AXIS_COLOR, CHART_PRIMARY, CHART_SPLIT_LINE, useEcharts } from "../useEcharts";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, error, loading } = useBlockData(() => props.block);

const series = computed(() => extractSeries(records.value, props.block));
const chartType = computed(() => props.block.options?.chartType ?? "bar");

const { el } = useEcharts(() => {
  const data = series.value;
  if (!data.length) {
    return null;
  }
  if (chartType.value === "pie") {
    return {
      color: ["#38bdf8", "#818cf8", "#34d399", "#fbbf24", "#fb7185", "#22d3ee", "#a78bfa", "#4ade80"],
      tooltip: { trigger: "item" },
      legend: { type: "scroll", textStyle: { color: CHART_AXIS_COLOR, fontSize: 10 }, bottom: 0 },
      series: [
        {
          type: "pie",
          radius: ["42%", "68%"],
          center: ["50%", "44%"],
          data: data.map((item) => ({ name: item.label, value: item.value })),
          label: { color: CHART_AXIS_COLOR, fontSize: 10, formatter: "{b}: {d}%" },
        },
      ],
    } satisfies echarts.EChartsOption;
  }
  const categories = data.map((item) => item.label);
  const values = data.map((item) => item.value);
  const isLine = chartType.value === "line";
  return {
    tooltip: { trigger: "axis" },
    grid: { left: 46, right: 18, top: 26, bottom: 34 },
    xAxis: {
      type: "category",
      data: categories,
      axisLabel: {
        color: CHART_AXIS_COLOR,
        fontSize: 10,
        interval: 0,
        rotate: categories.length > 6 ? 24 : 0,
        hideOverlap: true,
      },
      axisLine: { lineStyle: { color: CHART_SPLIT_LINE } },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: CHART_AXIS_COLOR, fontSize: 10 },
      splitLine: { lineStyle: { color: CHART_SPLIT_LINE } },
    },
    series: [
      {
        type: isLine ? "line" : "bar",
        data: values,
        itemStyle: { color: CHART_PRIMARY },
        barMaxWidth: 26,
        ...(isLine ? { smooth: true, areaStyle: { opacity: 0.18 } } : {}),
      },
    ],
  } satisfies echarts.EChartsOption;
}, [series, chartType]);
</script>

<template>
  <div class="bs-chart">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <template v-else>
      <div ref="el" class="bs-chart__canvas"></div>
      <span v-if="!loading && !series.length" class="bs-status__hint bs-chart__empty">暂无数据</span>
    </template>
  </div>
</template>

<style scoped>
.bs-chart {
  position: relative;
  width: 100%;
  height: 100%;
}

.bs-chart__canvas {
  width: 100%;
  height: 100%;
}

.bs-chart__empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
