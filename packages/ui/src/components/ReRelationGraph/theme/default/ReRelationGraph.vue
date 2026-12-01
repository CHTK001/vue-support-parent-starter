<script setup lang="ts">
/**
 * ReRelationGraph · default 主题
 *
 * <p>主题层只做两件事：给出主题标识类名、把 props / 事件 / 插槽原样透传给核心。
 * 外观差异一律走 CSS 变量，不在模板里分叉逻辑。</p>
 *
 * <p>核心入口是 {@link GraphCore}：按 {@code engine}（缺省 {@code "g6"}）分发到完整
 * G6 或轻量 G6 Lite。实例能力（fitView / select / addNode / shortestPath …）由
 * {@link forwardCore} 按清单一把转发，两个引擎的同名 API 行为一致（Lite 不支持的
 * 能力为 no-op / 空结果，见 README）。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { ref } from "vue";
import GraphCore from "../../internals/GraphCore.vue";
import { forwardCore, type CoreHandle } from "../../internals/exposeCore";

defineOptions({ name: "ReRelationGraph", inheritAttrs: false });

const core = ref<CoreHandle | null>(null);

defineExpose(forwardCore(core));
</script>

<template>
  <GraphCore ref="core" v-bind="$attrs" class="rrg-theme-default">
    <!-- 透传核心插槽：html 节点内容（ER 表卡）/ 工具栏扩展 / 节点与边提示 / 右键菜单。
         不传对应插槽时核心行为与历史完全一致。 -->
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
  </GraphCore>
</template>
