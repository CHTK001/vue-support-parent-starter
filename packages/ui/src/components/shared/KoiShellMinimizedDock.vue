<template>
  <button v-if="visible" type="button" class="koi-shell-dock" :title="tooltip || title" :style="{ bottom: `${12 + stackIndex * 8}px` }" @click="emit('restore')">
    {{ title || "恢复窗口" }}
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ visible?: boolean; title?: string; tooltip?: string; stackIndex?: number }>(), {
  visible: false, title: "", tooltip: "", stackIndex: 0,
});
const emit = defineEmits<{ restore: [] }>();
</script>

<style scoped>
.koi-shell-dock { position: fixed; left: 12px; z-index: 2100; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border: 1px solid var(--el-border-color); border-radius: 8px; background: var(--el-bg-color-overlay); color: var(--el-text-color-primary); padding: 6px 10px; cursor: pointer; font-size: 12px; }
</style>
