<!-- 临时验收占位（2026-12-09）：ReSwitch 的 shared/SwitchLock.vue 源码被 git clean 事故删除，最小锁图标；验收后删除。 -->
<template>
  <svg class="switch-lock-shim" :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3a4 4 0 0 0-4 4v3H6v10h12V10h-2V7a4 4 0 0 0-4-4Zm-2 7V7a2 2 0 1 1 4 0v3h-4Z" fill="currentColor" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number | string }>(), { size: 12 });
</script>
