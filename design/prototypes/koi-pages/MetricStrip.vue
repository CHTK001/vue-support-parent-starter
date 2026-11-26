<script setup lang="ts">
import type { Specimen } from './content';
defineProps<{ item: Specimen; large?: boolean }>();
</script>

<template>
  <div v-if="item.metrics.length" class="metrics" :class="{ 'metrics--large': large }">
    <div v-for="metric in item.metrics" :key="metric.label" class="metric">
      <div><span>{{ metric.label }}</span><strong>{{ metric.value }}</strong></div>
      <div v-if="metric.percent !== undefined" class="metric-track"><i :style="{ transform: `scaleX(${metric.percent / 100})` }"></i></div>
    </div>
  </div>
</template>
