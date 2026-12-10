<script setup lang="ts">
/**
 * 递归分栏布局（内联自 reactive-layout，MIT）。
 *
 * <p>`split` 节点按 `sizes` 百分比排布子节点，两个子节点之间插一条分隔条；
 * `panel` 节点交给 LayoutPanel 渲染。拖动分隔条只调整相邻两项，并保证每项
 * 不小于 5%，避免拖出「看不见但关不掉」的面板。</p>
 */
import { computed, inject, ref, unref, type ComputedRef } from 'vue';
import type { LayoutNode, SplitNode } from './useLayout';
import ResizeHandle from './ResizeHandle.vue';
import LayoutPanel from './LayoutPanel.vue';

const props = defineProps<{
  node: LayoutNode;
}>();

const updateSizesForSplit = inject<(split: SplitNode, sizes: number[]) => void>('updateSizesForSplit')!;
/** 手柄形态由 ReSplitLayout 的 `handler` 属性注入（递归层逐级透传）；缺省 bar，直用方视觉不变 */
const handlerVariant = inject<ComputedRef<'bar' | 'ghost'>>('split-layout-handler');
const resizeVariant = computed<'bar' | 'ghost'>(() => unref(handlerVariant) ?? 'bar');

const containerEl = ref<HTMLElement | null>(null);
const hiddenPanelIds = inject<ComputedRef<string[]>>('split-layout-hidden-panels');

function isHidden(node: LayoutNode): boolean {
  return node.type === 'panel'
    ? (unref(hiddenPanelIds) ?? []).includes(node.id)
    : node.children.every(isHidden);
}

const visibleIndices = computed(() => props.node.type === 'split'
  ? props.node.children.flatMap((child, index) => isHidden(child) ? [] : [index])
  : []);

function onResize(split: SplitNode, rightIndex: number, delta: number) {
  if (!containerEl.value) return;
  const container = containerEl.value;
  const gutterSize = Array.from(container.children)
    .filter(child => child.classList.contains('resize-handle'))
    .reduce((size, child) => size + (split.direction === 'horizontal'
      ? (child as HTMLElement).offsetWidth
      : (child as HTMLElement).offsetHeight), 0);
  const totalSize = (split.direction === 'horizontal' ? container.offsetWidth : container.offsetHeight) - gutterSize;
  if (totalSize === 0) return;

  const leftIndex = visibleIndices.value[visibleIndices.value.indexOf(rightIndex) - 1];
  if (leftIndex === undefined) return;
  const visibleWeight = visibleIndices.value.reduce((weight, index) => weight + split.sizes[index], 0);
  const deltaPercent = (delta / totalSize) * visibleWeight;
  const newSizes = [...split.sizes];
  const minSize = visibleWeight * 0.05;

  const nextLeft = Math.min(newSizes[leftIndex] + newSizes[rightIndex] - minSize,
    Math.max(minSize, newSizes[leftIndex] + deltaPercent));
  newSizes[rightIndex] += newSizes[leftIndex] - nextLeft;
  newSizes[leftIndex] = nextLeft;

  updateSizesForSplit(split, newSizes);
}

function nodeKey(node: LayoutNode): string {
  return node.type === 'panel' ? node.id : `split-${node.direction}-${node.children.map(nodeKey).join('-')}`;
}
</script>

<template>
  <LayoutPanel v-if="node.type === 'panel'" :panel="node" />
  <div v-else ref="containerEl" class="split-container" :class="node.direction">
    <template v-for="(child, i) in node.children" :key="nodeKey(child)">
      <ResizeHandle
        v-if="visibleIndices.indexOf(i) > 0"
        :direction="node.direction"
        :variant="resizeVariant"
        @resize="(delta: number) => onResize(node as SplitNode, i, delta)"
      />
      <div
        v-show="!isHidden(child)"
        class="split-pane"
        :style="{
          flexBasis: '0px',
          flexGrow: node.sizes[i],
          flexShrink: 1,
        }"
      >
        <SplitLayout :node="child" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.split-container {
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.split-container.horizontal {
  flex-direction: row;
}
.split-container.vertical {
  flex-direction: column;
}
.split-pane {
  overflow: hidden;
  min-width: 0;
  min-height: 0;
}
</style>
