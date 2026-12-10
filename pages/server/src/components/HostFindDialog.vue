<!-- 临时验收占位（2026-12-09）：pages/server 的 HostFindDialog.vue 被 git clean 事故删除，空弹窗。验收后删除。 -->
<template>
  <div class="host-find-dialog-shim"></div>
</template>

<script setup lang="ts">
defineProps<{ modelValue?: boolean }>();
defineEmits<{ (e: "update:modelValue", v: boolean): void; (e: "pick", host: unknown): void }>();
</script>
