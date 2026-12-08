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
.chart-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: 260px;
  gap: 8px;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
}
.chart-grid__item {
  min-width: 0;
  min-height: 260px;
  padding: 8px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
@media (max-width: 1100px) {
  .chart-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
