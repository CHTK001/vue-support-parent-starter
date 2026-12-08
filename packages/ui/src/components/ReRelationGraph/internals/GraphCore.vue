<script setup lang="ts">
/**
 * ReRelationGraph · 引擎分发层
 *
 * <p>业务只通过 {@code engine} 选择渲染引擎，不在两个实现之间做任何自动切换：</p>
 * <ul>
 *   <li>{@code "g6"}（默认）：完整 G6 5.x 能力，见 {@link ./G6Graph.vue}；</li>
 *   <li>{@code "g6-lite"}：轻量 Canvas 引擎，见 {@link ./G6LiteGraph.vue}，
 *       支持节点/边、基础布局、平移缩放与基础数据更新；</li>
 * </ul>
 *
 * <p>切换引擎时用 {@code v-if + key} 卸载旧实例再挂新实例，两个引擎不共享画布、
 * 不共享事件，避免「旧图还在跑布局、新图已经接管容器」的竞态。</p>
 *
 * <p>Lite 只接收它支持的 props（白名单过滤）：分组轮廓、combo 折叠、小地图、
 * 右键浮层、HTML 节点、编辑历史等高级能力仅在 G6 生效，不会以「静默失效」的
 * 形式混进 Lite。</p>
 *
 * <p>Lite 实现按需加载（动态 import）：只选 G6 的宿主不会把
 * {@code @antv/g6-lite} / {@code regl} 打进首屏包。这里不用
 * {@code defineAsyncComponent}，而是显式保存加载后的组件对象 —— 异步组件包装层
 * 会让模板 ref 指到包装实例，主题层转发的命令式 API 就取不到底层实现了。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, ref, shallowRef, useAttrs, watch } from "vue";
import type { Component } from "vue";
import G6Graph from "./G6Graph.vue";
import { forwardCore, type CoreHandle } from "./exposeCore";

/** Lite 引擎组件（首次选择 g6-lite 时才拉取 chunk） */
const LiteGraph = shallowRef<Component>();
let liteLoading = false;

const ensureLite = () => {
  if (LiteGraph.value || liteLoading) return;
  liteLoading = true;
  void import("./G6LiteGraph.vue")
    .then((mod) => {
      LiteGraph.value = mod.default;
    })
    .catch((error) => {
      liteLoading = false;
      console.error("[ReRelationGraph] g6-lite 引擎加载失败", error);
    });
};

/** 渲染引擎：默认 G6；Lite 由调用方显式选择 */
export type GraphEngine = "g6" | "g6-lite";

const props = withDefaults(
  defineProps<{
    /** 渲染引擎，缺省 {@code "g6"}（保持历史行为） */
    engine?: GraphEngine;
  }>(),
  { engine: "g6" },
);

defineOptions({ name: "ReRelationGraphCore", inheritAttrs: false });

/** 主题层按 {@link CORE_GETTERS} / {@link CORE_METHODS} 一把转发，这里只换底层实例 */
const core = ref<CoreHandle | null>(null);
defineExpose(forwardCore(core));

const attrs = useAttrs();

/**
 * Lite 支持的属性白名单。
 *
 * <p>不在名单里的数据属性（combo / minimap / groupType / toolbar / history …）
 * 属于 G6 专属能力，直接丢弃；监听器（{@code onXxx}）与 class / style 一律保留。</p>
 */
const LITE_PROPS = new Set([
  "nodes",
  "edges",
  "height",
  "layout",
  "layoutOptions",
  "nodeSize",
  "edgeArrow",
  "edgeDashed",
  "edgeWidth",
  "edgeLabel",
  "clickSelect",
  "highlight",
  "tooltip",
  "nodeTooltip",
  "edgeTooltip",
  "tooltipOptions",
  "emptyText",
]);

const liteAttrs = computed<Record<string, unknown>>(() => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (
      key === "class" ||
      key === "style" ||
      key === "id" ||
      key.startsWith("on") ||
      key.startsWith("data-") ||
      key.startsWith("aria-")
    ) {
      out[key] = value;
      continue;
    }
    if (LITE_PROPS.has(key)) out[key] = value;
  }
  return out;
});

// 只选 Lite 的宿主才拉取 Lite chunk；G6 宿主首屏不下载 @antv/g6-lite / regl。
watch(
  () => props.engine,
  (value) => {
    if (value === "g6-lite" && typeof window !== "undefined") ensureLite();
  },
  { immediate: true },
);
</script>

<template>
  <G6Graph v-if="props.engine !== 'g6-lite'" key="g6" ref="core" v-bind="$attrs">
    <template v-if="$slots['node-content']" #node-content="scope">
      <slot name="node-content" v-bind="scope" />
    </template>
    <template v-if="$slots['toolbar-extra']" #toolbar-extra="scope">
      <slot name="toolbar-extra" v-bind="scope" />
    </template>
    <template v-if="$slots['node-tooltip']" #node-tooltip="scope">
      <slot name="node-tooltip" v-bind="scope" />
    </template>
    <template v-if="$slots['edge-tooltip']" #edge-tooltip="scope">
      <slot name="edge-tooltip" v-bind="scope" />
    </template>
    <template v-if="$slots['context-menu']" #context-menu="scope">
      <slot name="context-menu" v-bind="scope" />
    </template>
  </G6Graph>

  <component :is="LiteGraph" v-else-if="LiteGraph" key="g6-lite" ref="core" v-bind="liteAttrs">
    <template v-if="$slots['node-tooltip']" #node-tooltip="scope">
      <slot name="node-tooltip" v-bind="scope" />
    </template>
    <template v-if="$slots['edge-tooltip']" #edge-tooltip="scope">
      <slot name="edge-tooltip" v-bind="scope" />
    </template>
  </component>
</template>
