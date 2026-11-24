<!--
  CustomCanvas —— 自定义大屏舞台画布。

  12 列网格（GridLayout 拖拽缩放）+ 区块渲染 + 区块标题角标。
  editable=true 为配置态：可拖拽 / 缩放，hover 出现「设置 / 移除」；
  editable=false 为预览态：纯展示。

  公共展示样式（.bs-status__* / .bs-canvas__*）在此以非 scoped 样式提供，
  各区块组件直接复用，不各自重复定义。
-->
<script setup lang="ts">
import { computed } from "vue";
import { GridLayout, GridItem } from "@repo/theme/koi/views/home/gridLayout";
import { GRID_COLS } from "@repo/theme/koi/views/home/gridCompat";
import { blockComponents } from "./blocks";
import type { BigscreenBlock } from "./types";

/** 画布网格口径（大屏舞台固定行高，区别于 home 的自适应行高） */
const ROW_HEIGHT = 80;
const GRID_MARGIN = 8;

const props = defineProps<{
  blocks: BigscreenBlock[];
  editable: boolean;
}>();

const emit = defineEmits<{
  /** 拖拽 / 缩放结束：把 GridLayout 归位后的完整位置数组回写 */
  (e: "layout-change", items: { i: string; x: number; y: number; w: number; h: number }[]): void;
  (e: "remove", id: string): void;
  (e: "settings", id: string): void;
}>();

/** 只把位置交给 GridLayout；业务字段（type/options/source）不经它手 */
const layout = computed(() => props.blocks.map((block) => ({ i: block.i, x: block.x, y: block.y, w: block.w, h: block.h })));

const blockById = computed(() => {
  const map = new Map<string, BigscreenBlock>();
  props.blocks.forEach((block) => map.set(block.i, block));
  return map;
});

function onLayoutUpdated(items: { i: string; x: number; y: number; w: number; h: number }[]): void {
  if (props.editable) {
    emit("layout-change", items);
  }
}
</script>

<template>
  <div class="bs-canvas" :class="{ 'is-editable': editable }">
    <GridLayout
      :layout="layout"
      :is-draggable="editable"
      :is-resizable="editable"
      :cols="GRID_COLS"
      :row-height="ROW_HEIGHT"
      :margin="[GRID_MARGIN, GRID_MARGIN]"
      :use-css-transforms="true"
      :vertical-compact="true"
      :prevent-collision="false"
      class="bs-canvas__grid"
      @update:layout="onLayoutUpdated"
    >
      <GridItem
        v-for="item in layout"
        :key="item.i"
        :i="item.i"
        :x="item.x"
        :y="item.y"
        :w="item.w"
        :h="item.h"
        :min-w="2"
        :min-h="2"
        class="bs-canvas__item"
      >
        <div class="bs-canvas__cell">
          <div class="bs-canvas__head">
            <span class="bs-canvas__title">{{ blockById.get(item.i)?.title }}</span>
            <span v-if="blockById.get(item.i)?.source?.intervalSec" class="bs-canvas__refresh">
              {{ blockById.get(item.i)?.source?.intervalSec }}s
            </span>
          </div>
          <div class="bs-canvas__body">
            <component :is="blockComponents[blockById.get(item.i)!.type]" :block="blockById.get(item.i)!" />
          </div>
          <div v-if="editable" class="bs-canvas__overlay">
            <button type="button" class="bs-canvas__btn" title="设置区块" @click.stop="emit('settings', item.i)">设置</button>
            <button type="button" class="bs-canvas__btn is-danger" title="移除区块" @click.stop="emit('remove', item.i)">移除</button>
          </div>
        </div>
      </GridItem>
    </GridLayout>

    <div v-if="!blocks.length" class="bs-canvas__empty">
      <div class="bs-canvas__empty-title">{{ editable ? "从组件目录添加区块开始" : "大屏暂无区块" }}</div>
      <div class="bs-canvas__empty-desc">{{ editable ? "点击左侧目录中的组件即可添加" : "进入配置模式添加区块" }}</div>
    </div>
  </div>
</template>

<style>
/* 区块公共展示样式（非 scoped：各区块组件直接使用） */
.bs-status__error {
  width: 100%;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #fda4af;
  background: rgba(159, 18, 57, 0.18);
  border: 1px solid rgba(253, 164, 175, 0.35);
  border-radius: 6px;
  align-self: center;
  word-break: break-all;
}

.bs-status__hint {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: rgba(147, 180, 216, 0.65);
}
</style>

<style scoped>
.bs-canvas {
  position: relative;
  width: 100%;
  height: 100%;
}

.bs-canvas__grid {
  width: 100%;
}

.bs-canvas__item {
  display: flex;
  flex-direction: column;
}

.bs-canvas__cell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border: 1px solid rgba(56, 189, 248, 0.22);
  border-radius: 8px;
  background: linear-gradient(160deg, rgba(13, 27, 54, 0.92), rgba(8, 17, 36, 0.92));
  box-shadow: inset 0 0 22px rgba(56, 189, 248, 0.06);
}

.bs-canvas__head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px 4px;
}

.bs-canvas__title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #7dd3fc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bs-canvas__title::before {
  content: "";
  display: inline-block;
  width: 3px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: linear-gradient(180deg, #22d3ee, #818cf8);
  vertical-align: -1px;
}

.bs-canvas__refresh {
  flex: none;
  font-size: 10px;
  color: rgba(147, 180, 216, 0.6);
  font-variant-numeric: tabular-nums;
}

.bs-canvas__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 2px 10px 8px;
}

.bs-canvas__overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border-radius: 8px;
  background: rgba(4, 10, 24, 0.55);
  opacity: 0;
  transition: opacity var(--ease-out, 0.15s ease-out);
  pointer-events: none;
}

.bs-canvas__cell:hover .bs-canvas__overlay {
  opacity: 1;
  pointer-events: auto;
}

.bs-canvas__btn {
  padding: 6px 16px;
  border: 1px solid rgba(125, 211, 252, 0.5);
  border-radius: 999px;
  background: rgba(13, 27, 54, 0.9);
  color: #e8f4ff;
  font-size: 12px;
  cursor: pointer;
  transition: background var(--ease-out, 0.15s ease-out);
}

.bs-canvas__btn:hover {
  background: rgba(56, 189, 248, 0.25);
}

.bs-canvas__btn.is-danger {
  border-color: rgba(253, 164, 175, 0.5);
  color: #fecdd3;
}

.bs-canvas__btn.is-danger:hover {
  background: rgba(190, 18, 60, 0.35);
}

.bs-canvas__empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px dashed rgba(56, 189, 248, 0.3);
  border-radius: 10px;
  pointer-events: none;
}

.bs-canvas__empty-title {
  font-size: 14px;
  font-weight: 600;
  color: #7dd3fc;
}

.bs-canvas__empty-desc {
  font-size: 12px;
  color: rgba(147, 180, 216, 0.6);
}
</style>
