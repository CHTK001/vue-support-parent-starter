<template>
  <span class="pay-link-tip" :title="label ? `${label}：${value || '-'}` : (value || '-')">
    <slot>{{ value || "-" }}</slot>
  </span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ value?: string | null; label?: string }>(), { value: "", label: "" });
</script>

<style scoped>
.pay-link-tip {
  color: var(--el-text-color-primary);
  word-break: break-all;
}
</style>
