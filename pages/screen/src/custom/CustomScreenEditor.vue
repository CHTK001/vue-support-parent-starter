<!--
  CustomScreenEditor —— 自定义大屏配置态：工具栏 + 组件目录 + 可编辑画布。

  布局分层：工具栏（标题 / 保存 / 预览 / 恢复默认）→ 左目录 + 右画布。
  保存走 store 的 800ms 防抖；「预览」前先 flushSave 保证改动落盘。
-->
<script setup lang="ts">
import { ElMessageBox } from "element-plus";
import CustomCanvas from "./CustomCanvas.vue";
import BlockLibrary from "./BlockLibrary.vue";
import BlockSettingsDialog from "./BlockSettingsDialog.vue";
import type { BigscreenBlock } from "./types";
import type { CustomScreenStore } from "./useCustomScreen";
import ReButton from "@repo/ui/re-button";

const props = defineProps<{
  store: CustomScreenStore;
}>();

function onTitleChange(value: string): void {
  props.store.config.title = value;
  props.store.scheduleSave();
}

async function onPreview(): Promise<void> {
  await props.store.flushSave();
  props.store.editing = false;
}

async function onReset(): Promise<void> {
  try {
    await ElMessageBox.confirm("恢复默认将清空全部区块，且立即保存。确定继续？", "恢复默认", {
      confirmButtonText: "恢复默认",
      cancelButtonText: "取消",
      type: "warning",
    });
  } catch {
    return;
  }
  await props.store.resetToDefault();
}

function onSaveSettings(patch: Partial<BigscreenBlock>): void {
  const id = props.store.activeBlockId;
  if (id) {
    props.store.updateBlock(id, patch);
  }
}
</script>

<template>
  <div class="bs-editor">
    <div class="bs-editor__toolbar">
      <div class="bs-editor__toolbar-left">
        <span class="bs-editor__badge">配置模式</span>
        <el-input
          :model-value="store.config.title ?? ''"
          class="bs-editor__title"
          placeholder="大屏标题（默认：自定义大屏）"
          maxlength="40"
          @update:model-value="onTitleChange"
        />
      </div>
      <div class="bs-editor__toolbar-right">
        <span v-if="store.saveError" class="bs-editor__error">{{ store.saveError }}</span>
        <span v-else-if="store.saving" class="bs-editor__state">保存中…</span>
        <span v-else-if="store.dirty" class="bs-editor__state">有未保存改动</span>
        <ReButton :disabled="store.saving" @click="store.save()">保存</ReButton>
        <ReButton type="warning" plain :disabled="store.saving" @click="onReset">恢复默认</ReButton>
        <ReButton type="primary" @click="onPreview">预览</ReButton>
      </div>
    </div>

    <div class="bs-editor__main">
      <BlockLibrary @add="store.addBlock" />
      <div class="bs-editor__canvas-host">
        <CustomCanvas
          :blocks="store.config.blocks"
          :editable="true"
          @layout-change="store.applyLayout"
          @remove="store.removeBlock"
          @settings="store.openSettings"
        />
      </div>
    </div>

    <BlockSettingsDialog :block="store.activeBlock" @save="onSaveSettings" @close="store.closeSettings" />
  </div>
</template>

<style scoped>
.bs-editor {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  gap: 10px;
}

.bs-editor__toolbar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-bg-color);
}

.bs-editor__toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.bs-editor__badge {
  flex: none;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
}

.bs-editor__title {
  max-width: 360px;
}

.bs-editor__toolbar-right {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
}

.bs-editor__state {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.bs-editor__error {
  font-size: 12px;
  color: var(--el-color-danger);
}

.bs-editor__main {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 10px;
}

.bs-editor__canvas-host {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-dark);
  padding: 10px;
  overflow: auto;
}

/* 画布宿主给网格一个确定高度：这里给到 12 行（12×(80+8)），超出滚动 */
.bs-editor__canvas-host :deep(.bs-canvas) {
  min-height: 1080px;
}
</style>
