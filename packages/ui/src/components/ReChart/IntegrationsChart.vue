<!-- 临时验收占位（2026-12-09）：ReChart 的 IntegrationsChart.vue 被 git clean 事故删除，空图表。验收后删除。 -->
<template>
  <div class="chart-shim chart-shim--integrations" :style="{ height: height + 'px' }"></div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ data?: unknown; height?: number }>(), { height: 260 });
defineEmits<{ (e: "select", payload: unknown): void }>();
</script>
