<!-- 临时验收占位（2026-12-09）：profile 的 ProfileMemoryModules.vue 被 git clean 事故删除，空组件。验收后删除。 -->
<template>
  <div class="profile-memory-shim"></div>
</template>

<script setup lang="ts">
defineProps<{ data?: unknown; hostId?: string | number }>();
</script>
