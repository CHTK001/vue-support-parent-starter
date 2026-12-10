<!-- 临时验收占位（2026-12-09）：ReChart 子图表源码被 git clean 事故删除，最小空实现；验收后删除。 -->
<template>
  <div class="chart-shim chart-shim--multiples" :style="{ height: height + 'px' }"></div>
</template>

<script setup lang="ts">
defineProps<{ data?: unknown; height?: number }>();
</script>
