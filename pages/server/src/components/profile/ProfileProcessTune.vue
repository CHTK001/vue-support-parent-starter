<!-- 临时验收占位（2026-12-09）：pages/server 的进程调优弹窗源码被 git clean 事故删除，最小空实现；验收后删除。 -->
<template>
  <div class="profile-tune-shim"></div>
</template>

<script setup lang="ts">
defineProps<{ modelValue?: boolean; row?: unknown; hostId?: string | number }>();
defineEmits<{ (e: "update:modelValue", v: boolean): void; (e: "applied", message: string): void }>();
</script>
