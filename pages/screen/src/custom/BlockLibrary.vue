<!--
  BlockLibrary —— 自定义大屏编辑器左侧组件目录。

  展示 12 种区块类型（名称 + 一句话说明），点击即向画布追加一个该类型的
  新区块（默认尺寸取目录推荐值，位置由 vertical-compact 自动落位）。
  编辑器 UI 一律走 koi 主题变量（--el-*），与宿主应用同肤。
-->
<script setup lang="ts">
import { Plus } from "@element-plus/icons-vue";
import { BIGSCREEN_BLOCK_CATALOG } from "./types";
import type { BigscreenBlockType } from "./types";

const emit = defineEmits<{
  (e: "add", type: BigscreenBlockType): void;
}>();
</script>

<template>
  <aside class="bs-library">
    <div class="bs-library__header">
      <span class="bs-library__title">组件目录</span>
      <span class="bs-library__hint">点击添加到画布</span>
    </div>
    <div class="bs-library__list">
      <button
        v-for="item in BIGSCREEN_BLOCK_CATALOG"
        :key="item.type"
        type="button"
        class="bs-library__item"
        :title="`添加「${item.label}」`"
        @click="emit('add', item.type)"
      >
        <span class="bs-library__text">
          <span class="bs-library__label">{{ item.label }}</span>
          <span class="bs-library__desc">{{ item.description }}</span>
        </span>
        <el-icon class="bs-library__plus"><Plus /></el-icon>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.bs-library {
  display: flex;
  flex-direction: column;
  width: 240px;
  flex: none;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-bg-color);
  overflow: hidden;
}

.bs-library__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.bs-library__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.bs-library__hint {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.bs-library__list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bs-library__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--ease-out, 0.15s ease-out), background var(--ease-out, 0.15s ease-out);
}

.bs-library__item:hover {
  border-color: var(--el-color-primary);
  background: var(--el-fill-color-light);
}

.bs-library__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.bs-library__label {
  font-size: 13px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.bs-library__desc {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bs-library__plus {
  flex: none;
  color: var(--el-color-primary);
}
</style>
