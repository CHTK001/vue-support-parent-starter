<!-- 临时验收占位（2026-12-09）：pages/server release 的 ReleaseEmptyState.vue 被 git clean 事故删除，空组件。验收后删除。 -->
<template>
  <div class="release-empty-shim"></div>
</template>

<script setup lang="ts">
defineProps<{ title?: string; description?: string }>();
</script>
