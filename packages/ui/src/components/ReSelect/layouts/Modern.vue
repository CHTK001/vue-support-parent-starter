<script setup lang="ts">
/**
 * ReSelect Modern 布局
 *
 * 基于 ReSelect default 布局的轻量包装，仅追加现代化扁平样式类，
 * 保持 el-select 的完整能力（远程 / 多选 / 可搜索 / 可清空等）。
 */
import ReSelect from "../ReSelect.vue";
import "../../shared/modern-vars.css";

defineOptions({ name: "ReSelectModern", inheritAttrs: true });

const model = defineModel<string | number | (string | number)[] | null>({ default: "" });
</script>

<template>
  <!-- 显式使用 default 布局，避免 modern -> modern 的循环分发 -->
  <ReSelect layout="default" v-model="model" v-bind="$attrs" class="re-select--modern" />
</template>

<style scoped>
.re-select--modern {
  width: 100%;
}

.re-select--modern :deep(.el-select__wrapper) {
  border-radius: var(--rm-radius-md);
  box-shadow: none;
  background: var(--rm-bg);
  transition: box-shadow var(--rm-transition), background var(--rm-transition);
}

.re-select--modern :deep(.el-select__wrapper.is-focused) {
  border-color: var(--rm-border);
  box-shadow: none;
}
:global(.el-form-item.is-error) .re-select--modern :deep(.el-select__wrapper) {
  border-color: var(--el-color-danger);
}

.re-select--modern :deep(.el-select__selected-item) {
  color: var(--rm-text);
  font-size: var(--rm-font-md);
}

.re-select--modern :deep(.el-select__placeholder.is-transparent) {
  color: var(--rm-text-disabled);
}

.re-select--modern :deep(.el-select__caret) {
  color: var(--rm-text-secondary);
}
</style>
