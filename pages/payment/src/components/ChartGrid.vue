<template>
  <div class="chart-grid">
    <section v-for="chart in charts" :key="chart.title" class="chart-grid__item">
      <ReEcharts :option="chart.option" height="100%" />
    </section>
  </div>
</template>

<script setup lang="ts">
import ReEcharts from "@repo/ui/re-echarts";

defineProps<{ charts: Array<{ title: string; option: Record<string, unknown> }> }>();
</script>

<style scoped>
/* 按容器宽度自适应列数：半屏约两列，窄屏回落单列，宽屏自动铺满 */
.chart-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  grid-auto-rows: 240px;
  gap: 8px;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
}
.chart-grid__item {
  min-width: 0;
  min-height: 240px;
  padding: 8px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
@media (max-width: 1100px) {
  .chart-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
